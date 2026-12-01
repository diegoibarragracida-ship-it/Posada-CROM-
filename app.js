require('dotenv').config();
const express = require('express'), mongoose = require('mongoose'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const app = express();
app.set('view engine', 'ejs');
app.set('views', [path.join(__dirname, 'views'), path.join(process.cwd(), 'views'), '/var/task/views'].find(p => fs.existsSync(p)) || 'views');
// Netlify: quita el prefijo de la función y conecta a Mongo (conexión reutilizada)
app.use((req, res, next) => { req.url = req.url.replace(/^\/\.netlify\/functions\/api/, '') || '/'; next(); });
app.use(async (req, res, next) => {
  try { if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 }); next(); }
  catch (e) { console.error(e.message); res.status(500).send('Error de base de datos'); }
});
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
app.set('trust proxy', 1);
const SECRET = process.env.SESSION_SECRET || 'dev';
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('hex');
const getCookie = (req, n) => ((req.headers.cookie || '').split(/;\s*/).map(c => c.split('=')).find(c => c[0] === n) || [])[1];
const isAdmin = req => { const [exp, sig] = (getCookie(req, 'adm') || '').split('.'); if (!exp || !sig || +exp < Date.now()) return false;
  const ok = sign(exp); return sig.length === ok.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(ok)); };
const setAdmin = res => { const exp = String(Date.now() + 8 * 3600 * 1000); res.setHeader('Set-Cookie', `adm=${exp}.${sign(exp)}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=28800`); };

const EVENT = { host: 'Lic. Alfredo Hernández Ávila', title: 'Posada CROM', date: '2026-12-18T18:00:00-06:00',
  dateText: 'Viernes 18 de diciembre de 2026', time: '6:00 PM', place: 'Instalaciones de la CROM, Orizaba, Veracruz',
  maps: process.env.MAPS_URL || '#' };

const Guest = mongoose.model('Guest', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  code: { type: String, unique: true, index: true },
  passes: { type: Number, default: 1, min: 1 },
  status: { type: String, enum: ['pendiente', 'confirmado', 'declinado'], default: 'pendiente' },
  confirmed: { type: Number, default: 0 },
  message: { type: String, default: '' },
  respondedAt: Date,
  attended: { type: Boolean, default: false }
}, { timestamps: true }));

const auth = (req, res, next) => isAdmin(req) ? next() : res.redirect('/admin/login');
const base = req => process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

app.get('/', (req, res) => res.send('<h1 style="font-family:sans-serif;text-align:center;margin-top:20vh">🎄 Posada CROM<br><small>Usa tu enlace personal de invitación</small></h1>'));

app.get('/i/:code', async (req, res) => {
  const guest = await Guest.findOne({ code: req.params.code });
  if (!guest) return res.status(404).send('Invitación no encontrada');
  res.render('invitation', { guest, EVENT, sent: req.query.ok });
});
app.post('/i/:code', async (req, res) => {
  const g = await Guest.findOne({ code: req.params.code });
  if (!g) return res.status(404).send('Invitación no encontrada');
  const going = req.body.respuesta === 'si';
  g.status = going ? 'confirmado' : 'declinado';
  g.confirmed = going ? Math.min(Math.max(parseInt(req.body.asistentes) || 1, 1), g.passes) : 0;
  g.message = (req.body.mensaje || '').slice(0, 300);
  g.respondedAt = new Date();
  await g.save();
  res.redirect(`/i/${g.code}?ok=1`);
});

app.get('/admin/login', (req, res) => res.render('login', { error: req.query.e }));
app.post('/admin/login', (req, res) => {
  if (req.body.password && req.body.password === process.env.ADMIN_PASSWORD) { setAdmin(res); return res.redirect('/admin'); }
  res.redirect('/admin/login?e=1');
});
app.post('/admin/logout', (req, res) => { res.setHeader('Set-Cookie', 'adm=; Path=/; Max-Age=0'); res.redirect('/admin/login'); });

app.get('/admin', auth, async (req, res) => {
  const q = (req.query.q || '').trim(), f = req.query.estado || '';
  const filter = {};
  if (q) filter.name = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (f) filter.status = f;
  const [guests, all] = await Promise.all([Guest.find(filter).sort('-createdAt'), Guest.find()]);
  const stats = { invitados: all.length, pases: all.reduce((a, g) => a + g.passes, 0),
    confirmados: all.filter(g => g.status === 'confirmado').length, personas: all.reduce((a, g) => a + g.confirmed, 0),
    declinados: all.filter(g => g.status === 'declinado').length, pendientes: all.filter(g => g.status === 'pendiente').length,
    asistieron: all.filter(g => g.attended).reduce((a, g) => a + g.confirmed, 0) };
  res.render('admin', { guests, stats, q, f, base: base(req), EVENT });
});
app.post('/admin/guests', auth, async (req, res) => {
  const names = (req.body.name || '').split('\n').map(s => s.trim()).filter(Boolean);
  const passes = Math.max(parseInt(req.body.passes) || 1, 1);
  for (const name of names) await Guest.create({ name, passes, code: crypto.randomBytes(4).toString('hex') });
  res.redirect('/admin');
});
app.post('/admin/guests/:id/passes', auth, async (req, res) => {
  await Guest.findByIdAndUpdate(req.params.id, { passes: Math.max(parseInt(req.body.passes) || 1, 1) }); res.redirect('/admin');
});
app.post('/admin/guests/:id/attended', auth, async (req, res) => {
  const g = await Guest.findById(req.params.id); if (g) { g.attended = !g.attended; await g.save(); } res.redirect('/admin');
});
app.post('/admin/guests/:id/delete', auth, async (req, res) => { await Guest.findByIdAndDelete(req.params.id); res.redirect('/admin'); });
app.get('/admin/export.csv', auth, async (req, res) => {
  const gs = await Guest.find().sort('name');
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Nombre','Pases','Estado','Confirmados','Mensaje','Asistió','Enlace'].join(',')]
    .concat(gs.map(g => [g.name, g.passes, g.status, g.confirmed, g.message, g.attended ? 'Sí' : 'No', `${base(req)}/i/${g.code}`].map(esc).join(',')));
  res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename=invitados-posada-crom.csv').send('\uFEFF' + rows.join('\n'));
});

module.exports = app;
