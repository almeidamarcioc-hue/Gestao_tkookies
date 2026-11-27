import { Router } from "express";
import { pool } from "../db/index.js";
import { authenticateToken, requireRole, hashPassword, verifyPassword } from "../middlewares/auth.js";
import jwt from 'jsonwebtoken';

const router = Router();

// LISTAR
router.get("/", authenticateToken, requireRole('admin'), async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const offset = (page - 1) * limit;
  const search = req.query.search || "";

  try {
    // Nunca expor o hash da senha na listagem
    const COLUNAS = "id, nome, telefone, endereco, numero, complemento, bairro, cidade, login, role, is_revendedor, created_at, (senha IS NOT NULL AND senha <> '') AS tem_senha";
    let query = `SELECT ${COLUNAS} FROM clientes`;
    let countQuery = "SELECT COUNT(*) as total FROM clientes";
    let params = [];
    
    if (search) {
        query += " WHERE LOWER(nome) LIKE LOWER($1) OR telefone LIKE $1";
        countQuery += " WHERE LOWER(nome) LIKE LOWER($1) OR telefone LIKE $1";
        params.push(`%${search}%`);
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
  const { nome, telefone, endereco, numero, complemento, bairro, cidade, login, senha, is_revendedor } = req.body;
  console.log("Criando cliente:", nome, "Login:", login);
  try {
    const hashedSenha = senha && senha.trim() ? await hashPassword(senha) : null;
    await pool.query(
      "INSERT INTO clientes (nome, telefone, endereco, numero, complemento, bairro, cidade, login, senha, is_revendedor, role) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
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
        'cliente'
      ]
    );
    res.status(201).json({ message: "Cliente criado!" });
  } catch (error) {
    console.error("Erro ao criar cliente:", error);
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
  const { nome, telefone, endereco, numero, complemento, bairro, cidade, senha, senha_atual, is_revendedor, login } = req.body;
  const isAdmin = req.user.role === 'admin';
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
      const campos = "nome = $1, telefone = $2, endereco = $3, numero = $4, complemento = $5, bairro = $6, cidade = $7, senha = $8, is_revendedor = $9"
        + (alterarLogin ? ", login = $11" : "");
      const valores = [nome, telefone, endereco, numero, complemento, bairro, cidade, hashedSenha, is_revendedor || false, id];
      if (alterarLogin) valores.push(loginFinal);
      await pool.query(`UPDATE clientes SET ${campos} WHERE id = $10`, valores);
    } else {
      const campos = "nome = $1, telefone = $2, endereco = $3, numero = $4, complemento = $5, bairro = $6, cidade = $7, is_revendedor = $8"
        + (alterarLogin ? ", login = $10" : "");
      const valores = [nome, telefone, endereco, numero, complemento, bairro, cidade, is_revendedor || false, id];
      if (alterarLogin) valores.push(loginFinal);
      await pool.query(`UPDATE clientes SET ${campos} WHERE id = $9`, valores);
    }
    res.json({ message: "Cliente atualizado!" });
  } catch (error) {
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