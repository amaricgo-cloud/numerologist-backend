const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const cors = require('cors');

const {
  listRegistrations,
  createRegistration,
  updateRegistration,
  deleteRegistration
} = require('./storage');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ALLOWED_ORIGINS = new Set(
  (
    process.env.FRONTEND_ORIGINS ||
    'http://localhost:8000,http://127.0.0.1:8000,https://nj-anthony-carmel-registration-port.vercel.app'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

const VALID_STATUSES = new Set(['pending', 'contacted', 'scheduled', 'completed', 'cancelled']);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function validateRegistrationInput(body) {
  const errors = {};
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const birth = typeof body?.birth === 'string' ? body.birth.trim() : '';
  const number = typeof body?.number === 'string' ? body.number.trim() : '';
  const rasi = typeof body?.rasi === 'string' ? body.rasi.trim() : '';
  const star = typeof body?.star === 'string' ? body.star.trim() : '';
  const purpose = typeof body?.purpose === 'string' ? body.purpose.trim() : '';

  if (!name) {
    errors.name = 'Full name with initial is required.';
  } else if (name.length > 150) {
    errors.name = 'Full name must be 150 characters or fewer.';
  }

  if (!birth) {
    errors.birth = 'Date of birth is required.';
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || Number.isNaN(Date.parse(birth))) {
    errors.birth = 'Please provide a valid date of birth (YYYY-MM-DD).';
  }

  const digitsOnly = number.replace(/\D/g, '');
  if (!number) {
    errors.number = 'Contact number is required.';
  } else if (!/^[+\d\s()-]{7,25}$/.test(number) || digitsOnly.length < 7 || digitsOnly.length > 15) {
    errors.number = 'Please enter a valid contact phone number (7 to 15 digits).';
  }

  if (rasi.length > 100) {
    errors.rasi = 'Rasi must be 100 characters or fewer.';
  }

  if (star.length > 100) {
    errors.star = 'Star must be 100 characters or fewer.';
  }

  if (!purpose) {
    errors.purpose = 'Purpose of consultation is required.';
  } else if (purpose.length > 2000) {
    errors.purpose = 'Purpose must be 2000 characters or fewer.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    data: { name, birth, number, rasi, star, purpose }
  };
}

function sanitizeCsvCell(value) {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function wantsJsonResponse(req) {
  const accept = req.headers.accept || '';
  const contentType = req.headers['content-type'] || '';
  return contentType.includes('application/json') || accept.includes('application/json');
}

const app = express();
app.disable('x-powered-by');

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || ALLOWED_ORIGINS.has(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} is not allowed by CORS policy.`));
    },
    credentials: true
  })
);

app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'numerologist-backend',
    timestamp: new Date().toISOString()
  });
});

app.post('/api/registrations', async (req, res) => {
  const { isValid, errors, data } = validateRegistrationInput(req.body);

  if (!isValid) {
    if (wantsJsonResponse(req)) {
      return res.status(400).json({
        success: false,
        message: 'Please correct the highlighted fields and try again.',
        errors
      });
    }
    const items = Object.values(errors)
      .map((msg) => `<li>${escapeHtml(msg)}</li>`)
      .join('');
    return res
      .status(400)
      .type('html')
      .send(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Registration Error</title></head><body style="font-family:Segoe UI,Arial,sans-serif;padding:40px;max-width:640px;margin:auto;"><h1>Registration could not be submitted</h1><ul>${items}</ul><p><a href="http://127.0.0.1:8000/#details">Return to form</a></p></body></html>`);
  }

  const registration = await createRegistration(data);

  if (wantsJsonResponse(req)) {
    return res.status(201).json({
      success: true,
      message: 'Your registration has been received successfully. We will contact you to confirm your consultation.',
      registration: {
        id: registration.id,
        name: registration.name,
        birth: registration.birth,
        number: registration.number,
        rasi: registration.rasi,
        star: registration.star,
        purpose: registration.purpose,
        status: registration.status,
        createdAt: registration.createdAt
      }
    });
  }

  return res
    .status(201)
    .type('html')
    .send(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Registration Submitted</title></head><body style="font-family:Segoe UI,Arial,sans-serif;padding:40px;max-width:640px;margin:auto;background:#fbfaf6;color:#172b35;"><h1>Registration Received</h1><p>Thank you, <strong>${escapeHtml(registration.name)}</strong>. Your reference ID is <strong>${escapeHtml(registration.id)}</strong>.</p><p><a href="http://127.0.0.1:8000/#details">Return to Numerology Portal</a></p></body></html>`);
});

app.get('/api/admin/registrations', async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search : '';

  const all = await listRegistrations();
  const registrations = await listRegistrations({ status, search });

  const summary = {
    total: all.length,
    pending: all.filter((r) => r.status === 'pending').length,
    contacted: all.filter((r) => r.status === 'contacted').length,
    scheduled: all.filter((r) => r.status === 'scheduled').length,
    completed: all.filter((r) => r.status === 'completed').length,
    cancelled: all.filter((r) => r.status === 'cancelled').length
  };

  return res.json({
    success: true,
    summary,
    registrations
  });
});

app.get('/api/admin/registrations/export', async (req, res) => {
  const registrations = await listRegistrations({
    status: typeof req.query.status === 'string' ? req.query.status : 'all',
    search: typeof req.query.search === 'string' ? req.query.search : ''
  });

  const headers = [
    'Reference ID',
    'Submitted At',
    'Full Name',
    'Date of Birth',
    'Contact Number',
    'Rasi',
    'Star',
    'Purpose',
    'Status',
    'Appointment Date',
    'Admin Notes'
  ];

  const rows = [
    headers.map(sanitizeCsvCell).join(','),
    ...registrations.map((item) =>
      [
        item.id,
        item.createdAt,
        item.name,
        item.birth,
        item.number,
        item.rasi,
        item.star,
        item.purpose,
        item.status,
        item.appointmentDate,
        item.adminNotes
      ]
        .map(sanitizeCsvCell)
        .join(',')
    )
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="numerology-registrations.csv"');
  return res.send(rows.join('\r\n'));
});

app.patch('/api/admin/registrations/:id', async (req, res) => {
  const { id } = req.params;
  const updates = {};

  if (req.body?.status !== undefined) {
    const status = String(req.body.status).trim().toLowerCase();
    if (!VALID_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid status value.'
      });
    }
    updates.status = status;
  }

  if (req.body?.appointmentDate !== undefined) {
    const appointmentDate = String(req.body.appointmentDate).trim();
    if (appointmentDate.length > 100) {
      return res.status(400).json({
        success: false,
        error: 'Appointment date note must be 100 characters or fewer.'
      });
    }
    updates.appointmentDate = appointmentDate;
  }

  if (req.body?.adminNotes !== undefined) {
    const adminNotes = String(req.body.adminNotes).trim();
    if (adminNotes.length > 1000) {
      return res.status(400).json({
        success: false,
        error: 'Admin notes must be 1000 characters or fewer.'
      });
    }
    updates.adminNotes = adminNotes;
  }

  const updated = await updateRegistration(id, updates);
  if (!updated) {
    return res.status(404).json({
      success: false,
      error: 'Registration not found.'
    });
  }

  return res.json({
    success: true,
    registration: updated
  });
});

app.delete('/api/admin/registrations/:id', async (req, res) => {
  const deleted = await deleteRegistration(req.params.id);
  if (!deleted) {
    return res.status(404).json({
      success: false,
      error: 'Registration not found.'
    });
  }
  return res.json({ success: true });
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/', (req, res) => {
  res.redirect('/admin');
});

app.use((err, req, res, next) => {
  if (err?.message?.includes('CORS policy')) {
    return res.status(403).json({ success: false, error: err.message });
  }
  console.error(err);
  return res.status(500).json({
    success: false,
    error: 'Internal server error.'
  });
});

if (require.main === module) {
  app.listen(PORT, HOST, () => {
    const displayHost = HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
    console.log(`Numerologist backend listening on http://${displayHost}:${PORT}`);
    console.log(`Admin portal available at http://${displayHost}:${PORT}/admin`);
  });
}

module.exports = app;
