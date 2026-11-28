import React, { useState, useEffect } from 'react';
import api from '../services/api';
import {
  Container, Typography, Box, Paper, Grid, Card, CardContent,
  Table, TableBody, TableCell, TableHead, TableRow,
  Button, TextField, Dialog, DialogTitle, DialogContent, DialogActions,
  Chip, Alert, Tooltip, IconButton
} from '@mui/material';
import {
  AccountBalance, Payments, FilterList, TrendingUp, TrendingDown,
  Settings as SettingsIcon, Savings
} from '@mui/icons-material';
import AutoLogout from '../components/AutoLogout';

const CONTAS = ['Banco', 'Dinheiro'];
const ICONE = { Banco: <AccountBalance />, Dinheiro: <Payments /> };

const dinheiro = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const diaBR = (iso) => {
  if (!iso) return '-';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
};

function primeiroDiaDoMes() {
  const h = new Date();
  return new Date(h.getFullYear(), h.getMonth(), 1).toISOString().split('T')[0];
}
function hojeISO() {
  return new Date().toISOString().split('T')[0];
}

export default function CashFlow() {
  const [startDate, setStartDate] = useState(primeiroDiaDoMes());
  const [endDate, setEndDate] = useState(hojeISO());
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  // Dialogo de saldo inicial
  const [openSaldos, setOpenSaldos] = useState(false);
  const [saldos, setSaldos] = useState([]);
  const [salvandoSaldos, setSalvandoSaldos] = useState(false);

  useEffect(() => { carregar(); /* eslint-disable-next-line */ }, []);

  async function carregar() {
    setCarregando(true);
    setErro('');
    try {
      const res = await api.get('/financeiro/fluxo-caixa', { params: { startDate, endDate } });
      setDados(res.data);
    } catch (err) {
      setErro(err.response?.data?.error || 'Erro ao gerar o fluxo de caixa');
      setDados(null);
    } finally {
      setCarregando(false);
    }
  }

  async function abrirSaldos() {
    try {
      const res = await api.get('/financeiro/saldos-iniciais');
      setSaldos(res.data.map(s => ({
        conta: s.conta,
        saldo: s.saldo != null ? String(s.saldo) : '0',
        data_inicio: (s.data_inicio || '').slice(0, 10) || primeiroDiaDoMes(),
      })));
      setOpenSaldos(true);
    } catch (err) {
      alert('Erro ao carregar saldos: ' + (err.response?.data?.error || err.message));
    }
  }

  async function salvarSaldos() {
    setSalvandoSaldos(true);
    try {
      await api.put('/financeiro/saldos-iniciais', { saldos });
      setOpenSaldos(false);
      carregar();
    } catch (err) {
      alert('Erro ao salvar: ' + (err.response?.data?.error || err.message));
    } finally {
      setSalvandoSaldos(false);
    }
  }

  const semSaldoInicial = dados?.contas?.every(c => !c.data_inicio);

  return (
    <Container maxWidth="xl">
      <AutoLogout />

      <Box display="flex" alignItems="center" justifyContent="space-between" mb={3} flexWrap="wrap" gap={2}>
        <Typography variant="h4" fontWeight="bold" display="flex" alignItems="center" gap={1}>
          <Savings fontSize="large" color="primary" /> Fluxo de Caixa
        </Typography>
        <Button variant="outlined" startIcon={<SettingsIcon />} onClick={abrirSaldos}>
          Saldo inicial das contas
        </Button>
      </Box>

      {semSaldoInicial && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Nenhuma conta tem saldo inicial definido. Os saldos abaixo consideram apenas os
          lançamentos registrados no sistema e podem não bater com o dinheiro em caixa ou com o extrato.
        </Alert>
      )}

      <Paper sx={{ p: 2, mb: 3 }}>
        <Box display="flex" gap={2} alignItems="center" flexWrap="wrap">
          <TextField label="Data Início" type="date" size="small"
            value={startDate} onChange={e => setStartDate(e.target.value)}
            InputLabelProps={{ shrink: true }} />
          <TextField label="Data Fim" type="date" size="small"
            value={endDate} onChange={e => setEndDate(e.target.value)}
            InputLabelProps={{ shrink: true }} />
          <Button variant="contained" startIcon={<FilterList />} onClick={carregar} disabled={carregando}>
            {carregando ? 'Gerando...' : 'Filtrar'}
          </Button>
        </Box>
      </Paper>

      {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}

      {dados && (
        <>
          {/* Saldo por conta */}
          <Grid container spacing={2} mb={3}>
            {dados.contas.map(c => (
              <Grid item xs={12} md={4} key={c.conta}>
                <Card sx={{ height: '100%', borderLeft: '5px solid', borderColor: c.conta === 'Banco' ? 'primary.main' : 'success.main' }}>
                  <CardContent>
                    <Box display="flex" alignItems="center" gap={1} mb={1}>
                      {ICONE[c.conta]}
                      <Typography variant="subtitle1" fontWeight="bold">Conta {c.conta}</Typography>
                    </Box>
                    <Typography variant="h5" fontWeight="bold">{dinheiro(c.saldo_final)}</Typography>
                    <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
                      Abertura do período: {dinheiro(c.saldo_abertura)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      {c.data_inicio
                        ? `Saldo inicial ${dinheiro(c.saldo_inicial)} em ${diaBR(c.data_inicio)}`
                        : 'Sem saldo inicial definido'}
                    </Typography>
                    {(Number(c.a_receber) > 0 || Number(c.a_pagar) > 0) && (
                      <Box mt={1} pt={1} borderTop="1px dashed rgba(0,0,0,0.12)" display="flex" gap={1} flexWrap="wrap">
                        {Number(c.a_receber) > 0 && (
                          <Tooltip title="Lançamentos pendentes de entrada no período">
                            <Chip size="small" color="success" variant="outlined" label={`A receber ${dinheiro(c.a_receber)}`} />
                          </Tooltip>
                        )}
                        {Number(c.a_pagar) > 0 && (
                          <Tooltip title="Lançamentos pendentes de saída no período">
                            <Chip size="small" color="error" variant="outlined" label={`A pagar ${dinheiro(c.a_pagar)}`} />
                          </Tooltip>
                        )}
                      </Box>
                    )}
                  </CardContent>
                </Card>
              </Grid>
            ))}

            <Grid item xs={12} md={4}>
              <Card sx={{ height: '100%', bgcolor: '#F5F5F5' }}>
                <CardContent>
                  <Typography variant="subtitle1" fontWeight="bold" mb={1}>Total consolidado</Typography>
                  <Typography variant="h5" fontWeight="bold">{dinheiro(dados.resumo.saldo_final)}</Typography>
                  <Box mt={1} display="flex" flexDirection="column" gap={0.5}>
                    <Typography variant="body2" color="success.main" display="flex" alignItems="center" gap={0.5}>
                      <TrendingUp fontSize="small" /> Entradas {dinheiro(dados.resumo.entradas)}
                    </Typography>
                    <Typography variant="body2" color="error.main" display="flex" alignItems="center" gap={0.5}>
                      <TrendingDown fontSize="small" /> Saídas {dinheiro(dados.resumo.saidas)}
                    </Typography>
                    <Typography variant="body2" fontWeight="bold">
                      Resultado {dinheiro(dados.resumo.resultado)}
                    </Typography>
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          </Grid>

          {/* Movimento diário */}
          <Paper sx={{ p: 2, overflowX: 'auto' }}>
            <Typography variant="h6" mb={2}>Movimento diário (realizado)</Typography>
            {dados.movimentos.length === 0 ? (
              <Alert severity="info">Nenhum lançamento pago neste período.</Alert>
            ) : (
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Dia</TableCell>
                    {CONTAS.map(c => (
                      <React.Fragment key={c}>
                        <TableCell align="right">{c} entrada</TableCell>
                        <TableCell align="right">{c} saída</TableCell>
                        <TableCell align="right"><strong>{c} saldo</strong></TableCell>
                      </React.Fragment>
                    ))}
                    <TableCell align="right">Resultado do dia</TableCell>
                    <TableCell align="right"><strong>Saldo total</strong></TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {dados.movimentos.map(m => (
                    <TableRow key={m.dia} hover>
                      <TableCell>{diaBR(m.dia)}</TableCell>
                      {CONTAS.map(c => (
                        <React.Fragment key={c}>
                          <TableCell align="right" sx={{ color: 'success.main' }}>
                            {m.contas[c].entradas ? dinheiro(m.contas[c].entradas) : '—'}
                          </TableCell>
                          <TableCell align="right" sx={{ color: 'error.main' }}>
                            {m.contas[c].saidas ? dinheiro(m.contas[c].saidas) : '—'}
                          </TableCell>
                          <TableCell align="right"><strong>{dinheiro(m.contas[c].saldo)}</strong></TableCell>
                        </React.Fragment>
                      ))}
                      <TableCell align="right" sx={{ color: m.resultado >= 0 ? 'success.main' : 'error.main' }}>
                        {dinheiro(m.resultado)}
                      </TableCell>
                      <TableCell align="right"><strong>{dinheiro(m.saldo_total)}</strong></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Paper>
        </>
      )}

      {/* Saldo inicial */}
      <Dialog open={openSaldos} onClose={() => setOpenSaldos(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Saldo inicial das contas</DialogTitle>
        <DialogContent>
          <Alert severity="info" sx={{ mb: 2 }}>
            Informe quanto havia em cada conta na data de início. O fluxo de caixa parte desse
            valor e soma os lançamentos pagos a partir dali.
          </Alert>
          <Grid container spacing={2} sx={{ mt: 0 }}>
            {saldos.map((s, idx) => (
              <React.Fragment key={s.conta}>
                <Grid item xs={12} sm={4}>
                  <Box display="flex" alignItems="center" gap={1} height="100%">
                    {ICONE[s.conta]}
                    <Typography fontWeight="bold">{s.conta}</Typography>
                  </Box>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    label="Saldo" type="number" fullWidth size="small"
                    inputProps={{ step: "any" }}
                    value={s.saldo}
                    onChange={e => setSaldos(prev => prev.map((x, i) => i === idx ? { ...x, saldo: e.target.value } : x))}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    label="A partir de" type="date" fullWidth size="small"
                    InputLabelProps={{ shrink: true }}
                    value={s.data_inicio}
                    onChange={e => setSaldos(prev => prev.map((x, i) => i === idx ? { ...x, data_inicio: e.target.value } : x))}
                  />
                </Grid>
              </React.Fragment>
            ))}
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpenSaldos(false)}>Cancelar</Button>
          <Button variant="contained" onClick={salvarSaldos} disabled={salvandoSaldos}>
            {salvandoSaldos ? 'Salvando...' : 'Salvar'}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}
