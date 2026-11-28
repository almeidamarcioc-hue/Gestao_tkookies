import { Router } from "express";
import { pool } from "../db/index.js";
import { authenticateToken, requireRole, hashPassword, verifyPassword } from "../middlewares/auth.js";
import jwt from 'jsonwebtoken';

const router = Router();

// Monta o UPDATE de cliente com placeholders numerados na ordem em que os
// campos entram, em vez de indices fixos (origem de bug ao incluir coluna nova).
async function atualizarCliente({ id, nome, telefone, endereco, numero, complemento,
  bairro, cidade, is_revendedor, data_nascimento, hashedSenha, alterarLogin, loginFinal }) {
  const sets = [];
  const valores = [];
  const por = (coluna, valor) => {
    valores.push(valor);
    sets.push(coluna + " = $" + valores.length);
  };

  por("nome", nome);
  por("telefone", telefone);
  por("endereco", endereco);
  por("numero", numero);
  por("complemento", complemento);
  por("bairro", bairro);
  por("cidade", cidade);
  por("is_revendedor", is_revendedor || false);
  por("data_nascimento", data_nascimento);
  if (hashedSenha) por("senha", hashedSenha);
  if (alterarLogin) por("login", loginFinal);

  valores.push(id);
  const sql = "UPDATE clientes SET " + sets.join(", ") + " WHERE id = $" + valores.length;
  return pool.query(sql, valores);
}

// Telefone precisa de pelo menos 8 digitos, o mesmo piso da verificacao de
// duplicidade. Mascara e formatacao sao ignoradas.
function telefoneValido(valor) {
  return String(valor || "").replace(/\D/g, "").length >= 8;
}

// O indice unico parcial de telefone devolve 23505; traduz para mensagem util
// em vez de 500 generico.
function erroTelefoneDuplicado(error) {
  return error && error.code === '23505' &&
    String(error.constraint || "").includes('clientes_telefone_ativo_uidx');
}

// Aceita apenas AAAA-MM-DD plausivel: nao pode ser futura nem anterior a 1900.
function dataNascimentoValida(valor) {
  const texto = String(valor || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  if (d.toISOString().slice(0, 10) !== texto) return false; // rejeita 2026-02-31
  const hoje = new Date();
  return d <= hoje && d >= new Date("1900-01-01T00:00:00Z");
}

// LISTAR
router.get("/", authenticateToken, requireRole('admin'), async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const offset = (page - 1) * limit;
  const search = req.query.search || "";

  try {
    // Nunca expor o hash da senha na listagem
    const COLUNAS = "id, nome, telefone, endereco, numero, complemento, bairro, cidade, login, role, is_revendedor, COALESCE(ativo, TRUE) AS ativo, data_nascimento, created_at, (senha IS NOT NULL AND senha <> '') AS tem_senha";
    let query = `SELECT ${COLUNAS} FROM clientes`;
    let countQuery = "SELECT COUNT(*) as total FROM clientes";
    let params = [];
    
    // Filtros montados em lista para poderem se combinar (busca + situacao).
    const where = [];
    if (search) {
      params.push(`%${search}%`);
      where.push(`(LOWER(nome) LIKE LOWER($${params.length}) OR telefone LIKE $${params.length})`);
    }
    // ?ativo=true traz so os ativos (usado na tela de pedido); sem o parametro,
    // a listagem continua mostrando tudo, como a tela de clientes espera.
    if (req.query.ativo === 'true') where.push("COALESCE(ativo, TRUE) = TRUE");
    if (req.query.ativo === 'false') where.push("COALESCE(ativo, TRUE) = FALSE");

    if (where.length > 0) {
      const clausula = " WHERE " + where.join(" AND ");
      query += clausula;
      countQuery += clausula;
    }

    query += " ORDER BY nome ASC LIMIT $" + (params.length + 1) + " OFFSET $" + (params.length + 2);
    
    const countRes = await pool.query(countQuery, params);
    const result = await pool.query(query, [...params, limit, offset]);
    
    res.json({
      data: result.rows,
      total: Number(countRes.rows[0].total),
      page,
      limit
    });
  } catch (error) {
    console.error("Erro ao listar clientes:", error);
    res.status(500).json({ error: "Erro ao listar clientes", details: error.message });
  }
});

// SEQUENCIAR TELEFONE PLACEHOLDER
// Varios cadastros entraram com o mesmo telefone de preenchimento (ex.: 55999999999).
// Troca cada um por um sequencial unico que NAO pode ser um telefone real
// (prefixo de zeros), liberando o telefone para ser obrigatorio e unico.
router.post("/sequenciar-telefone", authenticateToken, requireRole('admin'), async (req, res) => {
  const alvo = String(req.body?.telefone || "").replace(/\D/g, "");
  const dryRun = req.body?.dry_run !== false;
  if (alvo.length < 8) {
    return res.status(400).json({ error: "Informe o telefone que deve ser sequenciado" });
  }
  const chave = alvo.slice(-9);

  const client = await pool.connect();
  try {
    const NORMALIZA = "RIGHT(REGEXP_REPLACE(COALESCE(telefone, ''), '[^0-9]', '', 'g'), 9)";
    const alvos = await client.query(
      `SELECT id, nome, telefone, COALESCE(ativo, TRUE) AS ativo
         FROM clientes WHERE ${NORMALIZA} = $1 ORDER BY id`,
      [chave]
    );
    if (alvos.rows.length === 0) {
      return res.status(404).json({ error: "Nenhum cadastro com esse telefone", telefone: alvo });
    }

    // Todos os telefones ja em uso, para o sequencial nunca colidir.
    const usados = await client.query(
      `SELECT DISTINCT ${NORMALIZA} AS chave FROM clientes WHERE telefone IS NOT NULL AND telefone <> ''`
    );
    const ocupados = new Set(usados.rows.map(r => r.chave));

    const plano = [];
    let n = 1;
    for (const c of alvos.rows) {
      let candidato;
      do {
        candidato = "000" + String(n).padStart(8, "0"); // 11 digitos, DDD inexistente
        n += 1;
      } while (ocupados.has(candidato.slice(-9)));
      ocupados.add(candidato.slice(-9));
      plano.push({ id: c.id, nome: c.nome, ativo: c.ativo, de: c.telefone, para: candidato });
    }

    if (dryRun) return res.json({ dry_run: true, total: plano.length, plano });

    await client.query("BEGIN");
    for (const item of plano) {
      await client.query("UPDATE clientes SET telefone = $1 WHERE id = $2", [item.para, item.id]);
    }
    await client.query("COMMIT");
    res.json({ dry_run: false, atualizados: plano.length, plano });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch (e) {}
    console.error("Erro ao sequenciar telefone:", error);
    res.status(500).json({ error: "Erro ao sequenciar telefone", details: error.message });
  } finally {
    client.release();
  }
});

// VERIFICA SE O TELEFONE JA TEM CADASTRO (publico, usado no auto-cadastro)
// Devolve o minimo necessario para o modal: se existe, se ha login e o login
// mascarado. Nunca devolve nome completo, endereco nem o login inteiro.
router.get("/verificar-telefone", async (req, res) => {
  const digitos = String(req.query.telefone || "").replace(/\D/g, "");
  if (digitos.length < 8) {
    return res.status(400).json({ error: "Telefone invalido" });
  }
  // Compara pelos ultimos 9 digitos: o cadastro antigo tem DDI/DDD inconsistente.
  const chave = digitos.slice(-9);
  try {
    const r = await pool.query(
      `SELECT id, nome, login, (senha IS NOT NULL AND senha <> '') AS tem_senha
         FROM clientes
        WHERE RIGHT(REGEXP_REPLACE(COALESCE(telefone, ''), '[^0-9]', '', 'g'), 9) = $1
          AND COALESCE(ativo, TRUE) = TRUE
        ORDER BY (login IS NOT NULL) DESC, id ASC`,
      [chave]
    );
    if (r.rows.length === 0) return res.json({ existe: false });

    const c = r.rows[0];
    const login = (c.login || "").trim();
    let loginMascarado = null;
    if (login) {
      const [antes, dominio] = login.includes("@") ? login.split("@") : [login, null];
      const visivel = antes.slice(0, Math.min(3, antes.length));
      loginMascarado = dominio
        ? `${visivel}${"*".repeat(Math.max(antes.length - visivel.length, 1))}@${dominio}`
        : `${visivel}${"*".repeat(Math.max(antes.length - visivel.length, 1))}`;
    }
    res.json({
      existe: true,
      quantidade: r.rows.length,
      tem_login: Boolean(login),
      tem_senha: Boolean(c.tem_senha),
      login_mascarado: loginMascarado,
      primeiro_nome: String(c.nome || "").trim().split(/\s+/)[0] || null,
    });
  } catch (error) {
    console.error("Erro ao verificar telefone:", error);
    res.status(500).json({ error: "Erro ao verificar telefone", details: error.message });
  }
});

// ATIVAR / INATIVAR CADASTRO
router.patch("/:id/ativo", authenticateToken, requireRole('admin'), async (req, res) => {
  const { id } = req.params;
  const ativo = req.body?.ativo;
  if (typeof ativo !== 'boolean') {
    return res.status(400).json({ error: "Informe ativo como true ou false" });
  }
  try {
    const r = await pool.query(
      "UPDATE clientes SET ativo = $1 WHERE id = $2 RETURNING id, nome, ativo",
      [ativo, id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: "Cliente nao encontrado" });
    res.json(r.rows[0]);
  } catch (error) {
    console.error("Erro ao alterar status do cliente:", error);
    res.status(500).json({ error: "Erro ao alterar status do cliente", details: error.message });
  }
});

// MESCLAR CADASTROS DUPLICADOS
// Move pedidos das origens para o destino, reaponta a descricao dos lancamentos
// financeiros e inativa as origens que ficarem sem pedido.
// Nao toca em pontos de fidelidade.
router.post("/mesclar", authenticateToken, requireRole('admin'), async (req, res) => {
  const destino = parseInt(req.body?.destino);
  const origens = [...new Set((req.body?.origens || []).map(Number))]
    .filter(n => Number.isInteger(n) && n > 0 && n !== destino);
  const dryRun = req.body?.dry_run !== false;

  if (!Number.isInteger(destino) || destino <= 0) {
    return res.status(400).json({ error: "Informe o cliente de destino" });
  }
  if (origens.length === 0) {
    return res.status(400).json({ error: "Informe ao menos uma origem diferente do destino" });
  }

  const client = await pool.connect();
  try {
    const destRes = await client.query(
      "SELECT id, nome, login, (senha IS NOT NULL AND senha <> '') AS tem_senha FROM clientes WHERE id = $1",
      [destino]
    );
    if (destRes.rows.length === 0) {
      return res.status(404).json({ error: "Cliente de destino nao encontrado", destino });
    }
    const dest = destRes.rows[0];
    if (!dest.login || !String(dest.login).trim()) {
      return res.status(422).json({
        motivo: "destino_sem_login",
        error: "O cliente de destino nao possui login; nada foi alterado",
        destino: { id: dest.id, nome: dest.nome }
      });
    }

    const origRes = await client.query(
      `SELECT c.id, c.nome, c.login,
              (SELECT COUNT(*)::int FROM pedidos p WHERE p.cliente_id = c.id) AS pedidos
         FROM clientes c WHERE c.id = ANY($1::int[]) ORDER BY c.id`,
      [origens]
    );
    const encontradas = origRes.rows.map(r => r.id);
    const inexistentes = origens.filter(id => !encontradas.includes(id));

    const pedRes = await client.query(
      "SELECT id FROM pedidos WHERE cliente_id = ANY($1::int[]) ORDER BY id",
      [encontradas]
    );
    const pedidoIds = pedRes.rows.map(r => r.id);

    const lancRes = await client.query(
      "SELECT COUNT(*)::int AS qtd FROM lancamentos_financeiros WHERE pedido_id = ANY($1::int[]) AND descricao LIKE 'Pedido #%'",
      [pedidoIds]
    );

    const previa = {
      destino: { id: dest.id, nome: dest.nome, login: dest.login, tem_senha: dest.tem_senha },
      origens: origRes.rows,
      inexistentes,
      pedidos_mover: pedidoIds.length,
      pedidos: pedidoIds,
      lancamentos_reapontar: lancRes.rows[0].qtd
    };

    if (dryRun) return res.json({ dry_run: true, ...previa });

    await client.query("BEGIN");
    const updPed = await client.query(
      "UPDATE pedidos SET cliente_id = $1 WHERE cliente_id = ANY($2::int[])",
      [destino, encontradas]
    );
    const updLanc = await client.query(
      `UPDATE lancamentos_financeiros
          SET descricao = 'Pedido #' || pedido_id || ' - ' || $2
        WHERE pedido_id = ANY($1::int[]) AND descricao LIKE 'Pedido #%'`,
      [pedidoIds, String(dest.nome || '').trim()]
    );
    const updCli = await client.query(
      `UPDATE clientes c
          SET ativo = FALSE
        WHERE c.id = ANY($1::int[])
          AND NOT EXISTS (SELECT 1 FROM pedidos p WHERE p.cliente_id = c.id)`,
      [encontradas]
    );
    await client.query("COMMIT");

    res.json({
      dry_run: false,
      ...previa,
      pedidos_movidos: updPed.rowCount,
      lancamentos_atualizados: updLanc.rowCount,
      origens_inativadas: updCli.rowCount
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch (e) {}
    console.error("Erro ao mesclar clientes:", error);
    res.status(500).json({ error: "Erro ao mesclar cadastros", details: error.message });
  } finally {
    client.release();
  }
});

// ITENS MAIS COMPRADOS
router.get("/:id/mais-comprados", authenticateToken, async (req, res) => {
  const { id } = req.params;
  if (req.user.role !== 'admin' && req.user.id !== parseInt(id)) {
    return res.status(403).json({ error: "Permissão negada" });
  }
  try {
    const result = await pool.query(`
      SELECT p.id, p.nome, p.preco_venda, p.preco_revenda, p.eh_destaque, p.desconto_destaque, p.estoque, SUM(ip.quantidade) as total_comprado,
             (SELECT imagem FROM produto_imagens WHERE produto_id = p.id ORDER BY eh_capa DESC LIMIT 1) as imagem
      FROM itens_pedido ip
      JOIN pedidos ped ON ip.pedido_id = ped.id
      JOIN produtos p ON ip.produto_id = p.id
      WHERE ped.cliente_id = $1
        AND ip.eh_brinde = false
        AND p.eh_brinde = false
        AND p.ativo = true
      GROUP BY p.id, p.nome, p.preco_venda, p.preco_revenda, p.eh_destaque, p.desconto_destaque, p.estoque
      ORDER BY total_comprado DESC
      LIMIT 5
    `, [id]);
    res.json(result.rows);
  } catch (error) {
    console.error("Erro ao buscar mais comprados:", error);
    res.status(500).json({ error: "Erro ao buscar itens mais comprados", details: error.message });
  }
});

// CRIAR
router.post("/", async (req, res) => {
  const { nome, telefone, endereco, numero, complemento, bairro, cidade, login, senha, is_revendedor, data_nascimento, cadastro_rapido } = req.body;
  console.log("Criando cliente:", nome, "Login:", login);
  // O cadastro rapido do pedido manual cria so nome/telefone de proposito;
  // o modal de "completar cadastro" cobra o resto depois.
  if (!telefoneValido(telefone)) {
    return res.status(400).json({ error: "Telefone e obrigatorio." });
  }
  if (!cadastro_rapido && !dataNascimentoValida(data_nascimento)) {
    return res.status(400).json({ error: "Data de nascimento e obrigatoria." });
  }
  try {
    const hashedSenha = senha && senha.trim() ? await hashPassword(senha) : null;
    const criado = await pool.query(
      "INSERT INTO clientes (nome, telefone, endereco, numero, complemento, bairro, cidade, login, senha, is_revendedor, role, data_nascimento) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id, nome, telefone, endereco, numero, complemento, bairro, cidade, login, role, is_revendedor, data_nascimento",
      [
        nome, 
        telefone || null,
        endereco || null,
        numero || null,
        complemento || null,
        bairro || null,
        cidade || null,
        (login && login.trim()) ? login : null,
        hashedSenha,
        is_revendedor || false,
        'cliente',
        data_nascimento || null
      ]
    );
    // Devolve o registro: a tela de pedido precisa do id para oferecer o
    // preenchimento do cadastro completo logo apos o cadastro rapido.
    res.status(201).json({ message: "Cliente criado!", cliente: criado.rows[0] });
  } catch (error) {
    console.error("Erro ao criar cliente:", error);
    if (erroTelefoneDuplicado(error)) {
      return res.status(409).json({ error: "Este telefone já está cadastrado em outro cliente ativo." });
    }
    if (error.code === '23505' || error.code === 'ER_DUP_ENTRY' || (error.message && error.message.includes('Duplicate entry'))) {
      return res.status(409).json({ error: "Este login já está em uso. Escolha outro." });
    }
    res.status(500).json({ error: "Erro ao criar cliente", details: error.message });
  }
});

// LOGIN CLIENTE
router.post("/login", async (req, res) => {
  const { login, senha } = req.body;
  const loginInformado = String(login || "").trim();
  try {
    // Busca case-insensitive; o match exato vem primeiro para desempatar
    // cadastros que diferem apenas por maiúsculas/minúsculas.
    const result = await pool.query(
      "SELECT * FROM clientes WHERE LOWER(login) = LOWER($1) ORDER BY (login = $1) DESC, id ASC",
      [loginInformado]
    );
    for (const user of result.rows) {
      const isBcrypt = user.senha && (user.senha.startsWith('$2b$') || user.senha.startsWith('$2a$'));
      let isValid = false;
      if (isBcrypt) {
        isValid = await verifyPassword(senha, user.senha);
      } else {
        // Senha em texto plano (legado) — compara diretamente e re-hasheia
        isValid = user.senha === senha;
        if (isValid) {
          const novaHash = await hashPassword(senha);
          await pool.query("UPDATE clientes SET senha = $1 WHERE id = $2", [novaHash, user.id]);
        }
      }
      if (isValid) {
        const token = jwt.sign({ id: user.id, role: user.role || 'cliente' }, process.env.JWT_SECRET, { expiresIn: '1h' });
        const { senha: _omitida, ...usuarioSemSenha } = user;
        res.json({ ...usuarioSemSenha, token });
        return;
      }
    }
    {
      // Nenhum cliente validou — tenta em revendedores
      const resRev = await pool.query(
        "SELECT * FROM revendedores WHERE LOWER(login) = LOWER($1) ORDER BY (login = $1) DESC, id ASC",
        [loginInformado]
      );

      for (const rev of resRev.rows) {
        const isBcryptRev = rev.senha && (rev.senha.startsWith('$2b$') || rev.senha.startsWith('$2a$'));
        let isValid = false;
        if (isBcryptRev) {
          isValid = await verifyPassword(senha, rev.senha);
        } else {
          isValid = rev.senha === senha;
          if (isValid) {
            const novaHash = await hashPassword(senha);
            await pool.query("UPDATE revendedores SET senha = $1 WHERE id = $2", [novaHash, rev.id]);
          }
        }
        if (isValid) {
          const token = jwt.sign({ id: rev.id, role: 'revendedor' }, process.env.JWT_SECRET, { expiresIn: '1h' });
          // Retorna um objeto compatível com o frontend, forçando is_revendedor = true
          res.json({
            id: rev.id,
            nome: rev.razao_social, // Mapeia Razão Social para Nome
            telefone: rev.telefone,
            endereco: `CEP: ${rev.cep}`, // Endereço genérico
            cidade: rev.cidade,
            login: rev.login,
            is_revendedor: true, // Garante acesso à área de parceiro
            tipo_usuario: 'revendedor',
            token
          });
          return;
        }
      }
    }
    res.status(401).json({ error: "Credenciais inválidas" });
  } catch (error) {
    console.error("Erro no login:", error);
    res.status(500).json({ error: "Erro no login", details: error.message });
  }
});

// LOGIN ADMIN
router.post("/admin/login", async (req, res) => {
  const { login, senha } = req.body;
  if (!process.env.ADMIN_LOGIN || !process.env.ADMIN_SENHA) {
    return res.status(500).json({ error: 'Configuração de admin ausente no servidor' });
  }
  const loginInformado = String(login || "").trim().toLowerCase();
  const loginEsperado = String(process.env.ADMIN_LOGIN).trim().toLowerCase();
  if (loginInformado === loginEsperado && senha === process.env.ADMIN_SENHA) {
    const token = jwt.sign({ id: 0, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, role: 'admin' });
  } else {
    res.status(401).json({ error: "Credenciais inválidas" });
  }
});

// PEDIDOS DO CLIENTE
router.get("/:id/pedidos", authenticateToken, async (req, res) => {
  const { id } = req.params;
  if (req.user.role !== 'admin' && req.user.id !== parseInt(id)) {
    return res.status(403).json({ error: "Permissão negada" });
  }
  try {
    const result = await pool.query("SELECT * FROM pedidos WHERE cliente_id = $1 ORDER BY created_at DESC", [id]);
    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erro ao buscar pedidos do cliente", details: error.message });
  }
});

// ATUALIZAR
router.put("/:id", authenticateToken, async (req, res) => {
  const { id } = req.params;
  if (req.user.role !== 'admin' && req.user.id !== parseInt(id)) {
    return res.status(403).json({ error: "Permissão negada" });
  }
  const { nome, telefone, endereco, numero, complemento, bairro, cidade, senha, senha_atual, is_revendedor, login, data_nascimento } = req.body;
  const isAdmin = req.user.role === 'admin';
  if (!telefoneValido(telefone)) {
    return res.status(400).json({ error: "Telefone e obrigatorio." });
  }
  if (!dataNascimentoValida(data_nascimento)) {
    return res.status(400).json({ error: "Data de nascimento e obrigatoria." });
  }
  console.log("Atualizando cliente:", id);
  try {
    // Alteração de login é exclusiva do admin (o cliente não muda o próprio login).
    // Checagem de duplicidade é case-insensitive para evitar cadastros como
    // "Fulano@x.com" e "fulano@x.com" convivendo como contas distintas.
    let alterarLogin = false;
    let loginFinal = null;
    if (isAdmin && login !== undefined) {
      alterarLogin = true;
      const limpo = String(login || "").trim();
      loginFinal = limpo === "" ? null : limpo;
      if (loginFinal) {
        const dup = await pool.query(
          "SELECT id FROM clientes WHERE LOWER(login) = LOWER($1) AND id <> $2",
          [loginFinal, id]
        );
        if (dup.rows.length > 0) {
          return res.status(409).json({ error: `O login "${loginFinal}" já está em uso por outro cliente (id ${dup.rows[0].id}).` });
        }
      }
    }

    if (senha && senha.trim() !== "") {
      // Validar senha atual
      if (!senha_atual) {
          return res.status(400).json({ error: "Senha atual é obrigatória para alterar a senha." });
      }
      const userRes = await pool.query("SELECT senha FROM clientes WHERE id = $1", [id]);
      if (userRes.rows.length === 0) return res.status(404).json({ error: "Cliente não encontrado" });
      
      const isValid = await verifyPassword(senha_atual, userRes.rows[0].senha);
      if (!isValid) {
          return res.status(401).json({ error: "Senha atual incorreta." });
      }

      const hashedSenha = await hashPassword(senha);
      await atualizarCliente({ id, nome, telefone, endereco, numero, complemento, bairro, cidade,
        is_revendedor, data_nascimento, hashedSenha, alterarLogin, loginFinal });
    } else {
      await atualizarCliente({ id, nome, telefone, endereco, numero, complemento, bairro, cidade,
        is_revendedor, data_nascimento, hashedSenha: null, alterarLogin, loginFinal });
    }
    res.json({ message: "Cliente atualizado!" });
  } catch (error) {
    if (erroTelefoneDuplicado(error)) {
      return res.status(409).json({ error: "Este telefone já está cadastrado em outro cliente ativo." });
    }
    if (error.code === '23505') {
      return res.status(409).json({ error: "Este login já está em uso por outro cliente." });
    }
    console.error("Erro ao atualizar cliente:", error);
    res.status(500).json({ error: "Erro ao atualizar cliente", details: error.message });
  }
});

// REDEFINIR SENHA (admin) — não exige a senha atual do cliente.
// A senha é gravada com hash; não há como recuperá-la depois, só redefinir.
router.patch("/:id/senha", authenticateToken, requireRole('admin'), async (req, res) => {
  const { id } = req.params;
  const { nova_senha } = req.body;

  if (!nova_senha || String(nova_senha).trim().length < 4) {
    return res.status(400).json({ error: "Informe uma senha com pelo menos 4 caracteres." });
  }

  try {
    const existe = await pool.query("SELECT id, login FROM clientes WHERE id = $1", [id]);
    if (existe.rows.length === 0) {
      return res.status(404).json({ error: "Cliente não encontrado" });
    }
    if (!existe.rows[0].login) {
      return res.status(400).json({ error: "Este cliente não possui login de acesso. Defina um login antes de cadastrar a senha." });
    }

    const hashedSenha = await hashPassword(String(nova_senha).trim());
    await pool.query("UPDATE clientes SET senha = $1 WHERE id = $2", [hashedSenha, id]);
    res.json({ message: "Senha redefinida com sucesso!" });
  } catch (error) {
    console.error("Erro ao redefinir senha do cliente:", error);
    res.status(500).json({ error: "Erro ao redefinir senha", details: error.message });
  }
});

// DELETAR
router.delete("/:id", authenticateToken, requireRole('admin'), async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query("DELETE FROM clientes WHERE id = $1", [id]);
    res.json({ message: "Cliente removido!" });
  } catch (error) {
    console.error("Erro ao remover cliente:", error);
    res.status(500).json({ error: "Erro ao remover cliente", details: error.message });
  }
});

export default router;