import { useState, useEffect } from "react";
import api from "../services/api";
import {
  Box, Button, TextField, Typography, Container, Grid,
  Dialog, DialogTitle, DialogContent, DialogActions, Alert, Stack
} from "@mui/material";
import { WhatsApp, PhoneIphone } from "@mui/icons-material";
import { useNavigate, Link } from "react-router-dom";

const estiloCampo = { '& .MuiOutlinedInput-root': { borderRadius: '12px', bgcolor: 'rgba(255,255,255,0.5)' } };

export default function ClientRegister() {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    nome: "", telefone: "", data_nascimento: "", endereco: "", numero: "",
    complemento: "", bairro: "", cidade: "", login: "", senha: ""
  });
  const [duplicado, setDuplicado] = useState(null); // resultado de /verificar-telefone
  const [verificando, setVerificando] = useState(false);
  const [whatsapp, setWhatsapp] = useState("5555997312557");

  useEffect(() => {
    api.get('/configuracoes')
      .then(res => { if (res.data?.whatsapp_number) setWhatsapp(res.data.whatsapp_number); })
      .catch(() => {});
  }, []);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  // Verifica assim que o cliente sai do campo de telefone, para avisar antes
  // de ele preencher o resto do formulario à toa.
  async function verificarTelefone() {
    const digitos = (formData.telefone || "").replace(/\D/g, "");
    if (digitos.length < 8) return false;
    setVerificando(true);
    try {
      const res = await api.get('/clientes/verificar-telefone', { params: { telefone: digitos } });
      if (res.data?.existe) {
        setDuplicado(res.data);
        return true;
      }
      setDuplicado(null);
      return false;
    } catch {
      return false; // indisponibilidade da checagem nao impede o cadastro
    } finally {
      setVerificando(false);
    }
  }

  function abrirWhatsapp() {
    const texto = encodeURIComponent(
      `Ola! Tentei me cadastrar no site da TKookies, mas meu telefone ${formData.telefone} ja possui cadastro. ` +
      (duplicado?.tem_login
        ? `Preciso recuperar a senha do acesso ${duplicado.login_mascarado}.`
        : `Meu cadastro nao tem login e senha. Pode me ajudar a liberar o acesso?`)
    );
    window.open(`https://wa.me/${String(whatsapp).replace(/\D/g, "")}?text=${texto}`, '_blank', 'noopener');
  }

  const handleSave = async () => {
    if (!formData.nome || !formData.login || !formData.senha) {
      alert("Preencha os campos obrigatórios (Nome, Login, Senha)");
      return;
    }
    if ((formData.telefone || "").replace(/\D/g, "").length < 8) {
      alert("Informe um telefone válido.");
      return;
    }
    if (!formData.data_nascimento) {
      alert("Informe a data de nascimento.");
      return;
    }
    // Revalida no envio: o cliente pode ter alterado o telefone depois do blur.
    if (await verificarTelefone()) return;

    try {
      await api.post("/clientes", formData);
      alert("Cadastro realizado com sucesso! Faça login para continuar.");
      navigate("/");
    } catch (err) {
      const msg = err.response?.data?.error || err.response?.data?.details || "Erro ao cadastrar.";
      alert(msg);
    }
  };

  return (
    <Box sx={{ bgcolor: '#FFFAF5', minHeight: '100vh' }}>
    <Container maxWidth="sm" sx={{ py: 8 }}>
      <Box sx={{ bgcolor: 'white', borderRadius: 5, boxShadow: '0 4px 24px rgba(44,24,16,0.10)', p: 4 }}>
        <Typography variant="h4" mb={3} fontWeight="bold" textAlign="center" sx={{ color: '#2C1810', fontFamily: '"Playfair Display", serif' }}>Criar Conta</Typography>
        <Grid container spacing={2}>
          <Grid item xs={12}>
            <TextField label="Nome Completo" name="nome" fullWidth value={formData.nome} onChange={handleChange} required sx={estiloCampo} />
          </Grid>
          <Grid item xs={12} sm={7}>
            <TextField
              label="Telefone" name="telefone" fullWidth required
              value={formData.telefone} onChange={handleChange}
              onBlur={verificarTelefone}
              helperText={verificando ? "Verificando..." : " "}
              sx={estiloCampo}
            />
          </Grid>
          <Grid item xs={12} sm={5}>
            <TextField
              label="Data de Nascimento" name="data_nascimento" type="date" fullWidth required
              value={formData.data_nascimento} onChange={handleChange}
              InputLabelProps={{ shrink: true }}
              inputProps={{ max: new Date().toISOString().split('T')[0] }}
              helperText=" "
              sx={estiloCampo}
            />
          </Grid>
          <Grid item xs={12} sm={9}>
            <TextField label="Endereço" name="endereco" fullWidth value={formData.endereco} onChange={handleChange} sx={estiloCampo} />
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField label="Número" name="numero" fullWidth value={formData.numero} onChange={handleChange} sx={estiloCampo} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="Complemento" name="complemento" fullWidth value={formData.complemento} onChange={handleChange} sx={estiloCampo} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="Bairro" name="bairro" fullWidth value={formData.bairro} onChange={handleChange} sx={estiloCampo} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="Cidade" name="cidade" fullWidth value={formData.cidade} onChange={handleChange} sx={estiloCampo} />
          </Grid>
          <Grid item xs={12}>
            <TextField label="Login (Email ou Usuário)" name="login" fullWidth value={formData.login} onChange={handleChange} required sx={estiloCampo} />
          </Grid>
          <Grid item xs={12}>
            <TextField label="Senha" name="senha" type="password" fullWidth value={formData.senha} onChange={handleChange} required sx={estiloCampo} />
          </Grid>
          <Grid item xs={12}>
            <Button variant="contained" fullWidth size="large" onClick={handleSave} sx={{ borderRadius: 50, bgcolor: '#D4580A', '&:hover': { bgcolor: '#B84508' }, py: 1.5 }}>CADASTRAR</Button>
          </Grid>
          <Grid item xs={12} textAlign="center">
            <Button component={Link} to="/" sx={{ color: '#5D4037', textTransform: 'none' }}>Voltar para o Início</Button>
          </Grid>
        </Grid>
      </Box>
    </Container>

    <Dialog open={Boolean(duplicado)} onClose={() => setDuplicado(null)} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <PhoneIphone color="warning" /> Telefone já cadastrado
      </DialogTitle>
      <DialogContent>
        <Alert severity="warning" sx={{ mb: 2 }}>
          O telefone <strong>{formData.telefone}</strong> já possui cadastro
          {duplicado?.primeiro_nome ? <> em nome de <strong>{duplicado.primeiro_nome}</strong></> : null}.
        </Alert>

        {duplicado?.tem_login ? (
          <Stack spacing={1}>
            <Typography variant="body2">
              O acesso cadastrado é <strong>{duplicado.login_mascarado}</strong>.
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Se você esqueceu a senha, fale com a TKookies pelo WhatsApp que a gente redefine para você.
            </Typography>
          </Stack>
        ) : (
          <Stack spacing={1}>
            <Typography variant="body2">
              Esse cadastro ainda <strong>não tem login e senha</strong>.
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Entre em contato com a TKookies pelo WhatsApp para liberarem o seu acesso.
            </Typography>
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexDirection: 'column', gap: 1, p: 2 }}>
        <Button fullWidth variant="contained" color="success" startIcon={<WhatsApp />} onClick={abrirWhatsapp}>
          {duplicado?.tem_login ? "Recuperar senha pelo WhatsApp" : "Falar com a TKookies"}
        </Button>
        <Button fullWidth onClick={() => setDuplicado(null)}>Corrigir o telefone</Button>
        <Button fullWidth component={Link} to="/" onClick={() => setDuplicado(null)} sx={{ color: '#5D4037' }}>
          Já tenho conta, quero entrar
        </Button>
      </DialogActions>
    </Dialog>
    </Box>
  );
}
