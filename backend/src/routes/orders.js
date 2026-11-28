import { Router } from "express";
import { pool } from "../db/index.js";
import { printUsb, checkUsb } from "../utils/printer.js";
import { requireRole } from "../middlewares/auth.js";

const router = Router();

// Pix entra na conta Banco; especie, na conta Dinheiro. Qualquer outra forma
// cai em Banco, que e o padrao do sistema.
function contaDoPagamento(formaPagamento) {
  return String(formaPagamento || '').toLowerCase().includes('dinheiro') ? 'Dinheiro' : 'Banco';
}

// MIGRACAO: pedidos de revenda antigos guardavam o id do revendedor em
// cliente_id, que e FK para clientes. Passa a identidade para revendedor_id e
// libera cliente_id. So mexe em pedido de revenda sem revendedor_id e cujo
// cliente_id exista de fato na tabela revendedores.
router.post("/migrar-revendedor-id", requireRole('admin'), async (req, res) => {
  const dryRun = req.body?.dry_run !== false;
  const client = await pool.connect();
  try {
    const CANDIDATOS = `
      FROM pedidos p
      WHERE p.tipo_cliente = 'revendedor'
        AND p.revendedor_id IS NULL
        AND p.cliente_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM revendedores r WHERE r.id = p.cliente_id)
    `;
    const previa = await client.query(`
      SELECT p.id, p.cliente_id AS vira_revendedor_id, p.data_pedido::date AS data,
             p.valor_total, p.status,
             (SELECT COALESCE(razao_social, nome_contato) FROM revendedores r WHERE r.id = p.cliente_id) AS revendedor
      ${CANDIDATOS}
      ORDER BY p.id
    `);
    // Pedidos de revenda que nao podem migrar por nao existir revendedor com o id
    const orfaos = await client.query(`
      SELECT p.id, p.cliente_id
        FROM pedidos p
       WHERE p.tipo_cliente = 'revendedor'
         AND p.revendedor_id IS NULL
         AND (p.cliente_id IS NULL
              OR NOT EXISTS (SELECT 1 FROM revendedores r WHERE r.id = p.cliente_id))
       ORDER BY p.id
    `);
    const resumo = {
      migraveis: previa.rowCount,
      sem_revendedor_correspondente: orfaos.rowCount,
      revendedores: [...new Set(previa.rows.map(r => r.revendedor))],
    };
    if (dryRun) {
      return res.json({ dry_run: true, resumo, amostra: previa.rows.slice(0, 10), orfaos: orfaos.rows });
    }

    await client.query("BEGIN");
    const upd = await client.query(`
      UPDATE pedidos p
         SET revendedor_id = p.cliente_id,
             cliente_id = NULL
       WHERE p.tipo_cliente = 'revendedor'
         AND p.revendedor_id IS NULL
         AND p.cliente_id IS NOT NULL
         AND EXISTS (SELECT 1 FROM revendedores r WHERE r.id = p.cliente_id)
    `);
    await client.query("COMMIT");
    res.json({ dry_run: false, migrados: upd.rowCount, resumo });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch (e) {}
    console.error("Erro ao migrar revendedor_id:", error);
    res.status(500).json({ error: "Erro ao migrar pedidos de revenda", details: error.message });
  } finally {
    client.release();
  }
});

// CONTAGEM PÚBLICA DE PEDIDOS REALIZADOS
router.get("/count", async (req, res) => {
  try {
    const result = await pool.query("SELECT COUNT(*) AS total FROM pedidos");
    res.json({ total: Number(result.rows[0].total) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// LISTAR PEDIDOS (apenas admin)
router.get("/", requireRole('admin'), async (req, res) => {
  try {
    const { ativos, page, limit } = req.query;
    const params = [];
    let whereClause = '';

    if (ativos === 'true') {
      whereClause = "WHERE p.status NOT IN ('Finalizado', 'Cancelado')";
    }

    let paginationClause = '';
    if (page && limit) {
      const pageNum = Math.max(1, parseInt(page) || 1);
      const limitNum = Math.min(200, Math.max(1, parseInt(limit) || 50));
      const offset = (pageNum - 1) * limitNum;
      params.push(limitNum, offset);
      paginationClause = `LIMIT $${params.length - 1} OFFSET $${params.length}`;
    }

    const query = `
      SELECT p.*,
             COALESCE(c.nome, r.razao_social, 'Cliente Balcão') as cliente_nome,
             COALESCE(c.telefone, r.telefone) as cliente_telefone
      FROM pedidos p
      LEFT JOIN clientes c ON p.cliente_id = c.id AND (p.tipo_cliente IS NULL OR p.tipo_cliente = 'consumidor')
      LEFT JOIN revendedores r ON r.id = COALESCE(p.revendedor_id, CASE WHEN p.tipo_cliente = 'revendedor' THEN p.cliente_id END)
      ${whereClause}
      ORDER BY p.data_pedido DESC, p.id DESC
      ${paginationClause}
    `;
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erro ao listar pedidos", details: error.message });
  }
});

// OBTER PEDIDO POR ID
router.get("/:id", async (req, res) => {
  const { id } = req.params;
  try {
    // Busca primeiro para validar propriedade
    const queryHeader = `
      SELECT p.*,
             COALESCE(c.nome, r.razao_social, 'Cliente Balcão') as cliente_nome,
             COALESCE(c.telefone, r.telefone) as telefone,
             COALESCE(c.endereco, r.cidade) as endereco,
             COALESCE(c.numero, '') as numero,
             COALESCE(c.bairro, r.estado) as bairro,
             COALESCE(c.cidade, r.cidade) as cidade,
             CASE WHEN p.tipo_cliente = 'revendedor' THEN true ELSE false END as is_revendedor
      FROM pedidos p
      LEFT JOIN clientes c ON p.cliente_id = c.id AND (p.tipo_cliente IS NULL OR p.tipo_cliente = 'consumidor')
      LEFT JOIN revendedores r ON r.id = COALESCE(p.revendedor_id, CASE WHEN p.tipo_cliente = 'revendedor' THEN p.cliente_id END)
      WHERE p.id = $1
    `;
    const headerRes = await pool.query(queryHeader, [id]);
    
    if (headerRes.rows.length === 0) {
      return res.status(404).json({ error: "Pedido não encontrado" });
    }

    const pedido = headerRes.rows[0];

    // Clientes só podem ver seus próprios pedidos
    if (req.user.role !== 'admin' && pedido.cliente_id !== req.user.id) {
      return res.status(403).json({ error: "Permissão negada" });
    }

    // Buscar Itens (produtos e combos)
    const queryItens = `
      SELECT pi.*,
             COALESCE(p.nome, c.nome) as produto_nome,
             p.preco_revenda, p.eh_destaque, p.desconto_destaque,
             CASE WHEN pi.tipo = 'combo' THEN NULL
                  ELSE (SELECT imagem FROM produto_imagens WHERE produto_id = p.id ORDER BY eh_capa DESC LIMIT 1)
             END as imagem,
             COALESCE(p.estoque, c.estoque) as estoque
      FROM itens_pedido pi
      LEFT JOIN produtos p ON pi.produto_id = p.id AND pi.tipo != 'combo'
      LEFT JOIN combos c ON pi.combo_id = c.id AND pi.tipo = 'combo'
      WHERE pi.pedido_id = $1
    `;
    const itensRes = await pool.query(queryItens, [id]);
    
    pedido.itens = itensRes.rows;
    res.json(pedido);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erro ao buscar pedido", details: error.message });
  }
});

// CRIAR PEDIDO
router.post("/", async (req, res) => {
  const { cliente_id, data_pedido, forma_pagamento, observacao, frete, desconto, status, tipo_cliente, itens, origem, cupom_codigo, desconto_fidelidade, desconto_cupom, data_entrega_prevista, revendedor_id } = req.body;

  // Pedido de revenda guarda a identidade em revendedor_id; cliente_id (FK para
  // clientes) fica nulo. Clientes antigos mandavam o id do revendedor em
  // cliente_id — aqui isso e normalizado para nao gravar id trocado.
  const ehRevenda = (tipo_cliente || 'consumidor') === 'revendedor';
  const revendedorFinal = ehRevenda ? (revendedor_id || cliente_id || null) : (revendedor_id || null);
  const clienteFinal = ehRevenda ? null : (cliente_id || null);

  // Detalhamento do desconto. Se o cliente novo enviar o breakdown, usa-o; senão
  // infere pelo cupom_codigo (compatibilidade com pedidos/clientes antigos).
  const hasBreakdown = desconto_fidelidade != null || desconto_cupom != null;
  const dFidelidade = hasBreakdown
    ? Number(desconto_fidelidade || 0)
    : (cupom_codigo ? 0 : Number(desconto || 0));
  const dCupom = hasBreakdown
    ? Number(desconto_cupom || 0)
    : (cupom_codigo ? Number(desconto || 0) : 0);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Calcular total
    const totalItens = itens.reduce((acc, item) => acc + (Number(item.quantidade) * Number(item.valor_unitario)), 0);
    const valor_total = totalItens + Number(frete || 0) - Number(desconto || 0);

    const resPedido = await client.query(
      `INSERT INTO pedidos
       (cliente_id, data_pedido, forma_pagamento, observacao, frete, desconto, valor_total, status, tipo_cliente, cupom_codigo, desconto_fidelidade, desconto_cupom, data_entrega_prevista, revendedor_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
      [clienteFinal, data_pedido, forma_pagamento, observacao, frete || 0, desconto || 0, valor_total, status || 'Novo', tipo_cliente || 'consumidor', cupom_codigo || null, dFidelidade, dCupom, data_entrega_prevista || null, revendedorFinal]
    );
    const pedidoId = resPedido.rows[0].id;

    const comboItens = itens.filter(i => i.tipo === 'combo');
    const produtoItens = itens.filter(i => i.tipo !== 'combo');

    if (comboItens.length > 0) {
      const vals = [];
      const ph = comboItens.map((item, i) => {
        const b = i * 5;
        vals.push(pedidoId, item.produto_id, item.quantidade, item.valor_unitario, Number(item.quantidade) * Number(item.valor_unitario));
        return `($${b+1}, NULL, $${b+2}, 'combo', $${b+3}, $${b+4}, $${b+5})`;
      });
      await client.query(
        `INSERT INTO itens_pedido (pedido_id, produto_id, combo_id, tipo, quantidade, valor_unitario, valor_total) VALUES ${ph.join(', ')}`,
        vals
      );
    }

    if (produtoItens.length > 0) {
      const vals = [];
      const ph = produtoItens.map((item, i) => {
        const b = i * 5;
        vals.push(pedidoId, item.produto_id, item.quantidade, item.valor_unitario, Number(item.quantidade) * Number(item.valor_unitario));
        return `($${b+1}, $${b+2}, 'produto', $${b+3}, $${b+4}, $${b+5})`;
      });
      await client.query(
        `INSERT INTO itens_pedido (pedido_id, produto_id, tipo, quantidade, valor_unitario, valor_total) VALUES ${ph.join(', ')}`,
        vals
      );

      // Baixar estoque apenas dos itens que não vieram do carrinho
      const stockItems = produtoItens.filter(item => (item.origem || origem) !== 'carrinho');
      if (stockItems.length > 0) {
        const caseClause = stockItems.map((_, i) => `WHEN $${i*2+1} THEN estoque - $${i*2+2}`).join(' ');
        const ids = stockItems.map((_, i) => `$${i*2+1}`).join(', ');
        const vals = stockItems.flatMap(item => [item.produto_id, item.quantidade]);
        await client.query(
          `UPDATE produtos SET estoque = CASE id ${caseClause} END WHERE id IN (${ids})`,
          vals
        );
      }
    }

    // Lançamento financeiro do pedido (Entrada).
    // Reposto aqui: a integração existia e foi removida sem querer na reescrita
    // do commit a04184b, deixando o financeiro sem as receitas dos pedidos.
    // Fica dentro da transação para não existir pedido sem o lançamento.
    let nomePagador = "Cliente";
    if (revendedorFinal) {
      const r = await client.query(
        "SELECT COALESCE(razao_social, nome_contato) AS nome FROM revendedores WHERE id = $1",
        [revendedorFinal]
      );
      nomePagador = r.rows[0]?.nome || "Revendedor";
    } else if (clienteFinal) {
      const c = await client.query("SELECT nome FROM clientes WHERE id = $1", [clienteFinal]);
      nomePagador = c.rows[0]?.nome || "Cliente";
    }

    await client.query(
      `INSERT INTO lancamentos_financeiros (tipo, descricao, valor, data_vencimento, status, pedido_id, conta)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      ['Entrada', `Pedido #${pedidoId} - ${String(nomePagador).trim()}`, valor_total,
       data_pedido || new Date(), 'Pendente', pedidoId, contaDoPagamento(forma_pagamento)]
    );

    await client.query("COMMIT");

    // Incrementar uso do cupom (não bloqueia o pedido se falhar)
    if (cupom_codigo) {
      pool.query("UPDATE cupons SET usos_realizados = usos_realizados + 1 WHERE codigo = UPPER($1)", [cupom_codigo])
        .catch(e => console.error("Erro ao incrementar uso do cupom:", e.message));
    }

    // Pontos de fidelidade (não bloqueia o pedido se falhar)
    if (cliente_id) {
      try {
        const cfgRes = await pool.query("SELECT valor FROM configuracoes WHERE chave = 'pontos_por_real'");
        const pontosPorReal = cfgRes.rows[0] ? Number(cfgRes.rows[0].valor) : 1;

        // Débito: subtrair APENAS os pontos efetivamente usados como desconto de fidelidade
        // (100 pontos = R$1). Desconto de cupom NÃO consome pontos do cliente.
        if (dFidelidade > 0) {
          const pontosUsados = Math.round(dFidelidade * 100);
          await pool.query(
            "INSERT INTO pontos_fidelidade (cliente_id, pedido_id, pontos, tipo, descricao) VALUES ($1, $2, $3, 'debito', $4)",
            [cliente_id, pedidoId, pontosUsados, `Pontos usados no Pedido #${pedidoId}`]
          );
        }

        // Crédito: pontuar sobre o valor efetivamente pago (já com desconto aplicado)
        const pontos = Math.floor(valor_total * pontosPorReal);
        if (pontos > 0) {
          await pool.query(
            "INSERT INTO pontos_fidelidade (cliente_id, pedido_id, pontos, tipo, descricao) VALUES ($1, $2, $3, 'credito', $4)",
            [cliente_id, pedidoId, pontos, `Pedido #${pedidoId}`]
          );
        }
      } catch (e) {
        console.error("Erro ao processar pontos de fidelidade (não bloqueante):", e.message);
      }
    }

    res.status(201).json({ id: pedidoId, message: "Pedido criado com sucesso" });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ error: "Erro ao criar pedido" });
  } finally {
    client.release();
  }
});

// ATUALIZAR PEDIDO (apenas admin)
router.put("/:id", requireRole('admin'), async (req, res) => {
  const { id } = req.params;
  const { cliente_id, data_pedido, forma_pagamento, observacao, frete, desconto, status, tipo_cliente, itens, revendedor_id } = req.body;

  const ehRevenda = (tipo_cliente || 'consumidor') === 'revendedor';
  const revendedorFinal = ehRevenda ? (revendedor_id || cliente_id || null) : (revendedor_id || null);
  const clienteFinal = ehRevenda ? null : (cliente_id || null);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // 1. Restaurar estoque dos itens antigos (apenas produtos, não combos)
    const oldItens = await client.query("SELECT produto_id, combo_id, tipo, quantidade FROM itens_pedido WHERE pedido_id = $1", [id]);
    const oldProdutos = oldItens.rows.filter(i => i.tipo !== 'combo');
    const oldCombos = oldItens.rows.filter(i => i.tipo === 'combo');

    if (oldProdutos.length > 0) {
      const caseClause = oldProdutos.map((_, i) => `WHEN $${i*2+1} THEN estoque + $${i*2+2}`).join(' ');
      const ids = oldProdutos.map((_, i) => `$${i*2+1}`).join(', ');
      const vals = oldProdutos.flatMap(item => [item.produto_id, item.quantidade]);
      await client.query(
        `UPDATE produtos SET estoque = CASE id ${caseClause} END WHERE id IN (${ids})`,
        vals
      );
    }
    if (oldCombos.length > 0) {
      const caseClause = oldCombos.map((_, i) => `WHEN $${i*2+1} THEN estoque + $${i*2+2}`).join(' ');
      const ids = oldCombos.map((_, i) => `$${i*2+1}`).join(', ');
      const vals = oldCombos.flatMap(item => [item.combo_id, item.quantidade]);
      await client.query(
        `UPDATE combos SET estoque = CASE id ${caseClause} END WHERE id IN (${ids})`,
        vals
      );
    }

    // 2. Limpar itens antigos
    await client.query("DELETE FROM itens_pedido WHERE pedido_id = $1", [id]);

    // 3. Recalcular total
    const totalItens = itens.reduce((acc, item) => acc + (Number(item.quantidade) * Number(item.valor_unitario)), 0);
    const valor_total = totalItens + Number(frete || 0) - Number(desconto || 0);

    // 4. Atualizar Pedido
    await client.query(
      `UPDATE pedidos SET
       cliente_id = $1, data_pedido = $2, forma_pagamento = $3, observacao = $4,
       frete = $5, desconto = $6, valor_total = $7, status = $8, tipo_cliente = $9, revendedor_id = $11
       WHERE id = $10`,
      [clienteFinal, data_pedido, forma_pagamento, observacao, frete || 0, desconto || 0, valor_total, status, tipo_cliente, id, revendedorFinal]
    );

    // 5. Inserir novos itens e baixar estoque
    const novosCombos = itens.filter(i => i.tipo === 'combo');
    const novosProdutos = itens.filter(i => i.tipo !== 'combo');

    if (novosCombos.length > 0) {
      const vals = [];
      const ph = novosCombos.map((item, i) => {
        const b = i * 5;
        vals.push(id, item.produto_id, item.quantidade, item.valor_unitario, Number(item.quantidade) * Number(item.valor_unitario));
        return `($${b+1}, NULL, $${b+2}, 'combo', $${b+3}, $${b+4}, $${b+5})`;
      });
      await client.query(
        `INSERT INTO itens_pedido (pedido_id, produto_id, combo_id, tipo, quantidade, valor_unitario, valor_total) VALUES ${ph.join(', ')}`,
        vals
      );
      const caseClause = novosCombos.map((_, i) => `WHEN $${i*2+1} THEN estoque - $${i*2+2}`).join(' ');
      const ids = novosCombos.map((_, i) => `$${i*2+1}`).join(', ');
      const stockVals = novosCombos.flatMap(item => [item.produto_id, item.quantidade]);
      await client.query(`UPDATE combos SET estoque = CASE id ${caseClause} END WHERE id IN (${ids})`, stockVals);
    }

    if (novosProdutos.length > 0) {
      const vals = [];
      const ph = novosProdutos.map((item, i) => {
        const b = i * 5;
        vals.push(id, item.produto_id, item.quantidade, item.valor_unitario, Number(item.quantidade) * Number(item.valor_unitario));
        return `($${b+1}, $${b+2}, 'produto', $${b+3}, $${b+4}, $${b+5})`;
      });
      await client.query(
        `INSERT INTO itens_pedido (pedido_id, produto_id, tipo, quantidade, valor_unitario, valor_total) VALUES ${ph.join(', ')}`,
        vals
      );
      const caseClause = novosProdutos.map((_, i) => `WHEN $${i*2+1} THEN estoque - $${i*2+2}`).join(' ');
      const ids = novosProdutos.map((_, i) => `$${i*2+1}`).join(', ');
      const stockVals = novosProdutos.flatMap(item => [item.produto_id, item.quantidade]);
      await client.query(`UPDATE produtos SET estoque = CASE id ${caseClause} END WHERE id IN (${ids})`, stockVals);
    }

    // Mantém o lançamento financeiro em sincronia com o pedido editado.
    // Se o pedido for anterior à correção e não tiver lançamento, cria agora.
    const lanc = await client.query(
      "SELECT id FROM lancamentos_financeiros WHERE pedido_id = $1", [id]
    );
    if (lanc.rows.length > 0) {
      // A forma de pagamento pode ter mudado na edicao; a conta acompanha.
      await client.query(
        "UPDATE lancamentos_financeiros SET valor = $1, data_vencimento = $2, conta = $3 WHERE pedido_id = $4",
        [valor_total, data_pedido, contaDoPagamento(forma_pagamento), id]
      );
    } else {
      const c = clienteFinal
        ? await client.query("SELECT nome FROM clientes WHERE id = $1", [clienteFinal])
        : { rows: [] };
      const r = revendedorFinal
        ? await client.query("SELECT COALESCE(razao_social, nome_contato) AS nome FROM revendedores WHERE id = $1", [revendedorFinal])
        : { rows: [] };
      const nomePagador = (r.rows[0]?.nome || c.rows[0]?.nome || "Cliente").trim();
      await client.query(
        `INSERT INTO lancamentos_financeiros (tipo, descricao, valor, data_vencimento, status, pedido_id, conta)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        ['Entrada', `Pedido #${id} - ${nomePagador}`, valor_total, data_pedido, 'Pendente', id,
         contaDoPagamento(forma_pagamento)]
      );
    }

    await client.query("COMMIT");
    res.json({ message: "Pedido atualizado" });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ error: "Erro ao atualizar pedido" });
  } finally {
    client.release();
  }
});

// ATUALIZAR STATUS (apenas admin)
router.patch("/:id/status", requireRole('admin'), async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  try {
    await pool.query("UPDATE pedidos SET status = $1 WHERE id = $2", [status, id]);

    // Pedido cancelado não pode seguir contando como receita a receber.
    // Só remove o lançamento se ainda estiver Pendente: se já foi pago, o
    // dinheiro entrou de fato e a baixa tem que ser decidida manualmente.
    if (status === 'Cancelado') {
      await pool.query(
        "DELETE FROM lancamentos_financeiros WHERE pedido_id = $1 AND status = 'Pendente'",
        [id]
      );
    }

    res.json({ message: "Status atualizado" });
  } catch (error) {
    console.error("Erro ao atualizar status do pedido:", error);
    res.status(500).json({ error: "Erro ao atualizar status" });
  }
});

// CONFIG FRETE
router.get("/config/frete", async (req, res) => {
  try {
    const result = await pool.query("SELECT valor FROM configuracoes WHERE chave = 'valor_frete'");
    res.json({ valor: result.rows[0]?.valor || 0 });
  } catch (error) {
    res.json({ valor: 0 });
  }
});

export default router;