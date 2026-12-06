const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'registrations.json');

let writeQueue = Promise.resolve();

async function ensureStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DATA_FILE);
  } catch {
    await fs.writeFile(DATA_FILE, '[]\n', 'utf8');
  }
}

async function readAllRaw() {
  await ensureStore();
  const content = await fs.readFile(DATA_FILE, 'utf8');
  try {
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function enqueueWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

async function writeAllRaw(records) {
  await ensureStore();
  const tmpFile = `${DATA_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmpFile, `${JSON.stringify(records, null, 2)}\n`, 'utf8');
  await fs.rename(tmpFile, DATA_FILE);
}

function generateReferenceId() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `REG-${y}${m}${d}-${suffix}`;
}

async function listRegistrations({ status, search } = {}) {
  const records = await readAllRaw();
  let filtered = records;

  if (status && status !== 'all') {
    filtered = filtered.filter((item) => item.status === status);
  }

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter((item) =>
      [
        item.id,
        item.name,
        item.number,
        item.rasi,
        item.star,
        item.purpose,
        item.adminNotes
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q))
    );
  }

  return filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function createRegistration(payload) {
  return enqueueWrite(async () => {
    const records = await readAllRaw();
    const nowIso = new Date().toISOString();
    const record = {
      id: generateReferenceId(),
      name: payload.name,
      birth: payload.birth,
      number: payload.number,
      rasi: payload.rasi || '',
      star: payload.star || '',
      purpose: payload.purpose,
      status: 'pending',
      appointmentDate: '',
      adminNotes: '',
      createdAt: nowIso,
      updatedAt: nowIso
    };
    records.push(record);
    await writeAllRaw(records);
    return record;
  });
}

function updateRegistration(id, updates) {
  return enqueueWrite(async () => {
    const records = await readAllRaw();
    const index = records.findIndex((item) => item.id === id);
    if (index === -1) return null;

    const current = records[index];
    const updated = {
      ...current,
      status: updates.status ?? current.status,
      appointmentDate: updates.appointmentDate ?? current.appointmentDate,
      adminNotes: updates.adminNotes ?? current.adminNotes,
      updatedAt: new Date().toISOString()
    };
    records[index] = updated;
    await writeAllRaw(records);
    return updated;
  });
}

function deleteRegistration(id) {
  return enqueueWrite(async () => {
    const records = await readAllRaw();
    const index = records.findIndex((item) => item.id === id);
    if (index === -1) return false;
    records.splice(index, 1);
    await writeAllRaw(records);
    return true;
  });
}

module.exports = {
  listRegistrations,
  createRegistration,
  updateRegistration,
  deleteRegistration
};
