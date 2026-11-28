import { useState, useEffect } from "react";
import api from "../services/api";
import { 
  Box, Button, TextField, Typography, Paper, Table, TableBody, TableCell, 
  TableHead, TableRow, IconButton, Dialog, DialogTitle, DialogContent, DialogActions, Container, Grid, TablePagination,
  InputAdornment, Divider, Alert, Chip, Tooltip
} from "@mui/material";
import { Edit, Delete, Visibility, VisibilityOff, LockReset, CheckCircle, WarningAmber, ToggleOn, ToggleOff } from "@mui/icons-material";

export default function Clients() {
  const [clientes, setClientes] = useState([]);
  const [open, setOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [novaSenha, setNovaSenha] = useState("");
  const [verSenha, setVerSenha] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  
  // Paginação
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    carregarClientes();
  }, [page, rowsPerPage, searchTerm]);

  function carregarClientes() {
    // O backend espera page=1, mas o MUI usa page=0
    api.get(`/clientes?page=${page + 1}&limit=${rowsPerPage}&search=${searchTerm}`)
      .then(res => {
        // Suporte para resposta paginada ou array simples
        const dados = res.data.data || (Array.isArray(res.data) ? res.data : []);
        setClientes(dados);
        setTotal(res.data.total || dados.length);
      })
      .catch(() => {
        setClientes([]);
      });
  }

  function handleEdit(item) {
    setEditItem({ ...item });
    setNovaSenha("");
    setVerSenha(false);
    setOpen(true);
  }

  async function handleSaveEdit() {
    if ((editItem.telefone || "").replace(/\D/g, "").length < 8) {
      alert("Informe um telefone válido para o cliente.");
      return;
    }
    if (!(editItem.data_nascimento || "").slice(0, 10)) {
      alert("Informe a data de nascimento do cliente.");
      return;
    }
    try {
      // Envia apenas os campos editáveis. Nunca reenviar "senha" (a listagem
      // trazia o hash e o backend interpretava como troca de senha -> 400).
      const payload = {
        nome: editItem.nome,
        telefone: editItem.telefone,
        endereco: editItem.endereco,
        numero: editItem.numero,
        complemento: editItem.complemento,
        bairro: editItem.bairro,
        cidade: editItem.cidade,
        is_revendedor: editItem.is_revendedor || false,
        login: (editItem.login || "").trim(),
        data_nascimento: (editItem.data_nascimento || "").slice(0, 10),
      };
      await api.put(`/clientes/${editItem.id}`, payload);

      // Redefinição de senha é um endpoint separado (admin não informa a senha atual)
      if (novaSenha.trim()) {
        await api.patch(`/clientes/${editItem.id}/senha`, { nova_senha: novaSenha.trim() });
      }

      alert(novaSenha.trim() ? "Cliente atualizado e senha redefinida!" : "Cliente atualizado!");
      setOpen(false);
      carregarClientes();
    } catch (err) {
      alert("Erro ao atualizar: " + (err.response?.data?.error || err.message));
    }
  }

  async function handleToggleAtivo(cli) {
    const inativando = cli.ativo !== false;
    if (inativando && !window.confirm(`Inativar o cadastro de ${cli.nome}?`)) return;
    try {
      await api.patch(`/clientes/${cli.id}/ativo`, { ativo: !inativando });
      carregarClientes();
    } catch (err) {
      alert("Erro ao alterar situação: " + (err.response?.data?.error || err.message));
    }
  }

  async function handleDelete(id) {
    if (!confirm("Deseja excluir este cliente?")) return;
    try {
      await api.delete(`/clientes/${id}`);
      carregarClientes();
    } catch (err) {
      alert("Erro ao excluir.");
    }
  }

  return (
    <Container maxWidth="xl">
      <Typography variant="h4" mb={3} fontWeight="bold">Consulta de Clientes</Typography>
      
      <TextField 
        label="Buscar Cliente" 
        variant="outlined" 
        fullWidth 
        sx={{ mb: 3 }} 
        value={searchTerm}
        onChange={(e) => {
          setSearchTerm(e.target.value);
          setPage(0); // Volta para a primeira página ao pesquisar
        }}
      />

      <Paper sx={{ width: '100%', overflowX: 'auto' }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Nome</TableCell>
              <TableCell>Telefone</TableCell>
              <TableCell>Endereço</TableCell>
              <TableCell>Bairro</TableCell>
              <TableCell>Cidade</TableCell>
              <TableCell align="center">Acesso</TableCell>
              <TableCell align="center">Situação</TableCell>
              <TableCell align="center">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {clientes
              .map(cli => (
              <TableRow key={cli.id} sx={cli.ativo === false ? { opacity: 0.5 } : undefined}>
                <TableCell>{cli.nome}</TableCell>
                <TableCell>{cli.telefone}</TableCell>
                <TableCell>{cli.endereco}, {cli.numero} {cli.complemento}</TableCell>
                <TableCell>{cli.bairro}</TableCell>
                <TableCell>{cli.cidade}</TableCell>
                <TableCell align="center">
                  {cli.login && cli.tem_senha ? (
                    <Tooltip title={`Acesso ativo — login: ${cli.login}`}>
                      <Chip size="small" color="success" variant="outlined" icon={<CheckCircle />} label="Ativo" />
                    </Tooltip>
                  ) : !cli.login ? (
                    <Tooltip title="Cadastro incompleto: sem login e sem senha. Edite para liberar o acesso.">
                      <Chip size="small" color="warning" icon={<WarningAmber />} label="Sem acesso" />
                    </Tooltip>
                  ) : (
                    <Tooltip title={`Tem login (${cli.login}) mas ainda não tem senha definida.`}>
                      <Chip size="small" color="warning" variant="outlined" icon={<WarningAmber />} label="Sem senha" />
                    </Tooltip>
                  )}
                </TableCell>
                <TableCell align="center">
                  {cli.ativo === false ? (
                    <Tooltip title="Cadastro inativo — não aparece como opção em novos pedidos">
                      <Chip size="small" color="default" variant="outlined" label="Inativo" />
                    </Tooltip>
                  ) : (
                    <Chip size="small" color="success" variant="outlined" label="Ativo" />
                  )}
                </TableCell>
                <TableCell align="center">
                  <Tooltip title={cli.ativo === false ? "Reativar cadastro" : "Inativar cadastro"}>
                    <IconButton
                      color={cli.ativo === false ? "success" : "default"}
                      onClick={() => handleToggleAtivo(cli)}
                    >
                      {cli.ativo === false ? <ToggleOff /> : <ToggleOn />}
                    </IconButton>
                  </Tooltip>
                  <IconButton color="primary" onClick={() => handleEdit(cli)}><Edit /></IconButton>
                  <IconButton color="error" onClick={() => handleDelete(cli.id)}><Delete /></IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <TablePagination
          component="div"
          count={total}
          page={page}
          onPageChange={(e, newPage) => setPage(newPage)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }}
          labelRowsPerPage="Linhas por página"
        />
      </Paper>

      {/* Modal de Edição */}
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>Editar Cliente</DialogTitle>
        <DialogContent>
          {editItem && (
            <Box sx={{ mt: 1 }}>
              <Grid container spacing={2}>
                <Grid item xs={12} md={5}>
                  <TextField label="Nome" fullWidth required value={editItem.nome} onChange={e => setEditItem({...editItem, nome: e.target.value})} />
                </Grid>
                <Grid item xs={12} md={4}>
                  <TextField
                    label="Telefone"
                    fullWidth
                    required
                    value={editItem.telefone || ""}
                    onChange={e => setEditItem({...editItem, telefone: e.target.value})}
                    error={(editItem.telefone || "").replace(/\D/g, "").length < 8}
                    helperText={(editItem.telefone || "").replace(/\D/g, "").length < 8 ? "Obrigatorio" : " "}
                  />
                </Grid>
                <Grid item xs={12} md={3}>
                  <TextField
                    label="Data de Nascimento"
                    type="date"
                    fullWidth
                    required
                    value={(editItem.data_nascimento || "").slice(0, 10)}
                    onChange={e => setEditItem({ ...editItem, data_nascimento: e.target.value })}
                    InputLabelProps={{ shrink: true }}
                    inputProps={{ max: new Date().toISOString().split('T')[0] }}
                    error={!(editItem.data_nascimento || "").slice(0, 10)}
                    helperText={(editItem.data_nascimento || "").slice(0, 10) ? " " : "Obrigatoria"}
                  />
                </Grid>
                <Grid item xs={12} md={10}>
                  <TextField label="Endereço" fullWidth value={editItem.endereco} onChange={e => setEditItem({...editItem, endereco: e.target.value})} />
                </Grid>
                <Grid item xs={12} md={2}>
                  <TextField label="Número" fullWidth value={editItem.numero} onChange={e => setEditItem({...editItem, numero: e.target.value})} />
                </Grid>
                <Grid item xs={12} md={4}><TextField label="Complemento" fullWidth value={editItem.complemento} onChange={e => setEditItem({...editItem, complemento: e.target.value})} /></Grid>
                <Grid item xs={12} md={4}><TextField label="Bairro" fullWidth value={editItem.bairro} onChange={e => setEditItem({...editItem, bairro: e.target.value})} /></Grid>
                <Grid item xs={12} md={4}><TextField label="Cidade" fullWidth value={editItem.cidade} onChange={e => setEditItem({...editItem, cidade: e.target.value})} /></Grid>

                {/* ─── Dados de acesso ─────────────────────────────── */}
                <Grid item xs={12}>
                  <Divider sx={{ my: 1 }} />
                  <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
                    Dados de acesso
                  </Typography>
                </Grid>

                <Grid item xs={12} md={6}>
                  <TextField
                    label="Login"
                    fullWidth
                    value={editItem.login || ""}
                    onChange={e => setEditItem({ ...editItem, login: e.target.value })}
                    placeholder="ex: email@cliente.com"
                    helperText="Login que o cliente usa para entrar na loja. Deixe em branco para remover o acesso."
                  />
                </Grid>

                <Grid item xs={12} md={6}>
                  <TextField
                    label="Nova senha"
                    fullWidth
                    type={verSenha ? "text" : "password"}
                    value={novaSenha}
                    onChange={e => setNovaSenha(e.target.value)}
                    placeholder="Deixe em branco para manter a atual"
                    helperText={editItem.tem_senha
                      ? "Preencha apenas se quiser definir uma nova senha"
                      : "Este cliente ainda não tem senha — defina uma para liberar o acesso"}
                    InputProps={{
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            onClick={() => setVerSenha(v => !v)}
                            edge="end"
                            tabIndex={-1}
                            aria-label={verSenha ? "Ocultar senha" : "Mostrar senha"}
                          >
                            {verSenha ? <VisibilityOff /> : <Visibility />}
                          </IconButton>
                        </InputAdornment>
                      ),
                    }}
                  />
                </Grid>

                <Grid item xs={12}>
                  <Alert severity="info" icon={<LockReset />} sx={{ py: 0.5 }}>
                    A senha atual não pode ser exibida: ela é guardada de forma criptografada
                    (via única), por segurança. É possível apenas <strong>definir uma nova</strong> —
                    use o olhinho para conferir o que digitou antes de salvar.
                  </Alert>
                </Grid>
              </Grid>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleSaveEdit}>Atualizar</Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}