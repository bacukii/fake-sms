const DB_NAME = 'FakeSmsDB';
const DB_VERSION = 1;
const STORE_NAME = 'appState';

const DEFAULT_DATA = {
  id: 'main',
  contactNumber: '0831-9921-3078',
  draft: '',
  messages: [
    {
      id: crypto.randomUUID(),
      timestamp: 'Hari ini • 13:10',
      type: 'outgoing',
      text: 'Halo Nando Damisi, kami dari J&T Express akan melakukan proses delivery paket COD dengan nomor waybill JY2233283485 ke alamat anda di GMIM Sentrum Bitung, Jl. Sam Ratulangi Taman sentrum MAESA BITUNG SULAWESI UTARA , mohon kesediaannya untuk memastikan apakah anda benar memesan barang COD senilai Rp 91,191?\nTerima kasih'
    },
    {
      id: crypto.randomUUID(),
      timestamp: 'Hari ini • 14:36',
      type: 'incoming',
      text: 'Cancel'
    }
  ]
};

let state = structuredClone(DEFAULT_DATA);
let dbInstance = null;
let saveDebounceTimer = null;
let editingMessageId = null;
let editingMessageType = null;

if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist();
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js');
  });
}

function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      dbInstance.onclose = () => {
        dbInstance = null;
      };
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error);
  });
}

async function loadState() {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get('main');
    req.onsuccess = () => {
      if (req.result) state = req.result;
      renderAll();
    };
    req.onerror = () => renderAll();
  } catch {
    renderAll();
  }
}

async function saveState() {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(state);
  } catch {
    // Abaikan jika mode private tidak mengizinkan penulisan IndexedDB
  }
}

function scheduleSaveState() {
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => {
    saveState();
  }, 250);
}

// Normalisasi nomor HP Indonesia (+62 896-5836-7250 -> 0896-5836-7250)
function formatIndonesianPhone(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/[a-zA-Z]/.test(trimmed)) return trimmed;

  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return trimmed;

  if (digits.startsWith('62')) {
    digits = '0' + digits.slice(2);
  }

  if (digits.startsWith('08') && digits.length >= 10) {
    const part1 = digits.slice(0, 4);
    const part2 = digits.slice(4, 8);
    const part3 = digits.slice(8);
    return `${part1}-${part2}-${part3}`;
  }

  return digits;
}

function clampClockValue(val, max) {
  let num = parseInt(val, 10);
  if (isNaN(num) || num < 0) num = 0;
  if (num > max) num = max;
  return String(num).padStart(2, '0');
}

function formatTime24(dayId, hourInputId, minInputId) {
  const day = document.getElementById(dayId).value.trim();
  const hh = clampClockValue(document.getElementById(hourInputId).value, 23);
  const mm = clampClockValue(document.getElementById(minInputId).value, 59);
  const clock = `${hh}:${mm}`;

  return day ? `${day} • ${clock}` : clock;
}

function getCurrentTimestamp24() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `Hari ini • ${hh}:${mm}`;
}

function parseTimestampToInputs(ts, daySelectId, hourInputId, minInputId) {
  const daySelect = document.getElementById(daySelectId);
  const hourInput = document.getElementById(hourInputId);
  const minInput = document.getElementById(minInputId);

  if (!ts || !ts.trim()) {
    daySelect.value = '';
    return;
  }

  const parts = ts.split('•').map((s) => s.trim());
  let clockPart = '';

  if (parts.length === 2) {
    const allowedDays = ['Hari ini', 'Kemarin', ''];
    daySelect.value = allowedDays.includes(parts[0]) ? parts[0] : 'Hari ini';
    clockPart = parts[1];
  } else {
    daySelect.value = '';
    clockPart = parts[0];
  }

  const timeMatch = clockPart.match(/^(\d{1,2}):(\d{1,2})$/);
  if (timeMatch) {
    hourInput.value = clampClockValue(timeMatch[1], 23);
    minInput.value = clampClockValue(timeMatch[2], 59);
  }
}

function resetEditMode() {
  editingMessageId = null;
  editingMessageType = null;
  document.getElementById('btn-add-outgoing').textContent = '+ Keluar';
  document.getElementById('btn-add-incoming').textContent = '+ Masuk';
  document.getElementById('btn-cancel-edit-out').classList.add('hidden');
  document.getElementById('btn-cancel-edit-in').classList.add('hidden');
}

function startEditMessage(msg) {
  resetEditMode();
  editingMessageId = msg.id;
  editingMessageType = msg.type;

  if (msg.type === 'outgoing') {
    document.getElementById('out-message-text').value = msg.text;
    parseTimestampToInputs(msg.timestamp, 'out-day-select', 'out-hour', 'out-minute');
    document.getElementById('btn-add-outgoing').textContent = 'Simpan Edit';
    document.getElementById('btn-cancel-edit-out').classList.remove('hidden');
    document.getElementById('out-message-text').focus();
  } else {
    document.getElementById('in-message-text').value = msg.text;
    parseTimestampToInputs(msg.timestamp, 'in-day-select', 'in-hour', 'in-minute');
    document.getElementById('btn-add-incoming').textContent = 'Simpan Edit';
    document.getElementById('btn-cancel-edit-in').classList.remove('hidden');
    document.getElementById('in-message-text').focus();
  }

  renderConversationListInModal();
}

function renderAll() {
  const formattedNumber = formatIndonesianPhone(state.contactNumber) || '0831-9921-3078';
  state.contactNumber = formattedNumber;

  document.getElementById('display-contact-number').textContent = formattedNumber;
  document.getElementById('details-contact-number').textContent = formattedNumber;
  document.getElementById('details-bottom-number').textContent = formattedNumber;
  document.getElementById('edit-contact-input').value = formattedNumber;

  const input = document.getElementById('chat-input');
  input.value = state.draft || '';
  updateComposerButtons(input.value);

  const container = document.getElementById('message-container');
  container.innerHTML = '';

  state.messages.forEach((msg) => {
    if (msg.timestamp && msg.timestamp.trim() !== '') {
      const ts = document.createElement('div');
      ts.className = 'timestamp-divider';
      ts.textContent = msg.timestamp;
      container.appendChild(ts);
    }

    const row = document.createElement('div');
    row.className = `msg-row ${msg.type}`;

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = msg.text;

    row.appendChild(bubble);
    container.appendChild(row);
  });

  renderConversationListInModal();
  container.scrollTop = container.scrollHeight;
}

function renderConversationListInModal() {
  const list = document.getElementById('conversation-preview-list');
  list.innerHTML = '';

  if (state.messages.length === 0) {
    list.innerHTML = '<div style="font-size:12px;color:#565B63;text-align:center;padding:8px;">Belum ada pesan. Isi kolom di bawah.</div>';
    return;
  }

  state.messages.forEach((msg) => {
    const item = document.createElement('div');
    item.className = `conv-item ${msg.type}${editingMessageId === msg.id ? ' is-editing' : ''}`;

    const info = document.createElement('div');
    info.className = 'conv-item-info';

    const meta = document.createElement('div');
    meta.className = 'conv-item-meta';
    const labelArah = msg.type === 'outgoing' ? 'Keluar (Saya)' : 'Masuk (Pelanggan)';
    meta.textContent = msg.timestamp ? `${labelArah} • ${msg.timestamp}` : labelArah;

    const txt = document.createElement('div');
    txt.className = 'conv-item-text';
    txt.textContent = msg.text;

    info.appendChild(meta);
    info.appendChild(txt);

    const actions = document.createElement('div');
    actions.className = 'conv-item-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'btn-edit-item';
    editBtn.type = 'button';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => startEditMessage(msg));

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-del-item';
    delBtn.type = 'button';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', () => {
      if (editingMessageId === msg.id) {
        if (msg.type === 'outgoing') document.getElementById('out-message-text').value = '';
        if (msg.type === 'incoming') document.getElementById('in-message-text').value = '';
        resetEditMode();
      }
      state.messages = state.messages.filter((m) => m.id !== msg.id);
      saveState();
      renderAll();
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    item.appendChild(info);
    item.appendChild(actions);
    list.appendChild(item);
  });
}

function updateComposerButtons(text) {
  const hasText = text.trim().length > 0;
  document.getElementById('btn-gallery').classList.toggle('hidden', hasText);
  document.getElementById('icon-mic').classList.toggle('hidden', hasText);
  document.getElementById('icon-send').classList.toggle('hidden', !hasText);
  document.getElementById('btn-send-or-mic').classList.toggle('send-mode', hasText);
}

const chatInput = document.getElementById('chat-input');
chatInput.addEventListener('input', (e) => {
  state.draft = e.target.value;
  updateComposerButtons(state.draft);
  scheduleSaveState();
});

document.getElementById('btn-send-or-mic').addEventListener('click', () => {
  const text = chatInput.value.trim();
  if (!text) return;
  state.messages.push({
    id: crypto.randomUUID(),
    timestamp: getCurrentTimestamp24(),
    type: 'outgoing',
    text
  });
  state.draft = '';
  chatInput.value = '';
  updateComposerButtons('');
  clearTimeout(saveDebounceTimer);
  saveState();
  renderAll();
});

// Auto-format langsung saat paste atau selesai ketik nomor telepon
const contactInput = document.getElementById('edit-contact-input');
contactInput.addEventListener('paste', (e) => {
  e.preventDefault();
  const pasted = (e.clipboardData || window.clipboardData).getData('text');
  contactInput.value = formatIndonesianPhone(pasted);
});
contactInput.addEventListener('blur', () => {
  contactInput.value = formatIndonesianPhone(contactInput.value);
});

// Auto-format 2 digit pada input jam dan menit (00-23 : 00-59)
[
  ['out-hour', 23],
  ['out-minute', 59],
  ['in-hour', 23],
  ['in-minute', 59]
].forEach(([id, max]) => {
  const el = document.getElementById(id);
  el.addEventListener('blur', () => {
    el.value = clampClockValue(el.value, max);
  });
});

// Navigasi ke Layar 2 (Detail Kontak)
function openDetails() {
  document.getElementById('chat-view').classList.remove('active');
  document.getElementById('details-view').classList.add('active');
}

function closeDetails() {
  document.getElementById('details-view').classList.remove('active');
  document.getElementById('chat-view').classList.add('active');
}

document.getElementById('header-contact-trigger').addEventListener('click', openDetails);
document.getElementById('btn-open-details').addEventListener('click', openDetails);
document.getElementById('btn-back-details').addEventListener('click', closeDetails);

// Modal Pengaturan Percakapan
const editorModal = document.getElementById('editor-modal');
document.getElementById('btn-toggle-editor').addEventListener('click', () => {
  resetEditMode();
  renderConversationListInModal();
  editorModal.classList.remove('hidden');
});

document.getElementById('btn-close-editor').addEventListener('click', () => {
  const num = formatIndonesianPhone(contactInput.value);
  if (num) state.contactNumber = num;
  resetEditMode();
  saveState();
  renderAll();
  editorModal.classList.add('hidden');
});

document.getElementById('btn-cancel-edit-out').addEventListener('click', () => {
  document.getElementById('out-message-text').value = '';
  resetEditMode();
  renderConversationListInModal();
});

document.getElementById('btn-cancel-edit-in').addEventListener('click', () => {
  document.getElementById('in-message-text').value = '';
  resetEditMode();
  renderConversationListInModal();
});

document.getElementById('btn-quick-cancel').addEventListener('click', () => {
  document.getElementById('in-message-text').value = 'Cancel';
});

document.getElementById('btn-add-outgoing').addEventListener('click', () => {
  const text = document.getElementById('out-message-text').value.trim();
  if (!text) return;
  const timestamp = formatTime24('out-day-select', 'out-hour', 'out-minute');

  if (editingMessageId && editingMessageType === 'outgoing') {
    const target = state.messages.find((m) => m.id === editingMessageId);
    if (target) {
      target.timestamp = timestamp;
      target.text = text;
    }
    resetEditMode();
  } else {
    state.messages.push({
      id: crypto.randomUUID(),
      timestamp,
      type: 'outgoing',
      text
    });
  }

  document.getElementById('out-message-text').value = '';
  saveState();
  renderAll();
});

document.getElementById('btn-add-incoming').addEventListener('click', () => {
  const text = document.getElementById('in-message-text').value.trim();
  if (!text) return;
  const timestamp = formatTime24('in-day-select', 'in-hour', 'in-minute');

  if (editingMessageId && editingMessageType === 'incoming') {
    const target = state.messages.find((m) => m.id === editingMessageId);
    if (target) {
      target.timestamp = timestamp;
      target.text = text;
    }
    resetEditMode();
  } else {
    state.messages.push({
      id: crypto.randomUUID(),
      timestamp,
      type: 'incoming',
      text
    });
  }

  document.getElementById('in-message-text').value = '';
  saveState();
  renderAll();
});

document.getElementById('btn-apply-pair').addEventListener('click', () => {
  const num = formatIndonesianPhone(contactInput.value);
  if (num) state.contactNumber = num;

  const outText = document.getElementById('out-message-text').value.trim();
  const inText = document.getElementById('in-message-text').value.trim();

  if (outText) {
    const outTs = formatTime24('out-day-select', 'out-hour', 'out-minute');
    if (editingMessageId && editingMessageType === 'outgoing') {
      const target = state.messages.find((m) => m.id === editingMessageId);
      if (target) {
        target.timestamp = outTs;
        target.text = outText;
      }
    } else {
      state.messages.push({
        id: crypto.randomUUID(),
        timestamp: outTs,
        type: 'outgoing',
        text: outText
      });
    }
    document.getElementById('out-message-text').value = '';
  }

  if (inText) {
    const inTs = formatTime24('in-day-select', 'in-hour', 'in-minute');
    if (editingMessageId && editingMessageType === 'incoming') {
      const target = state.messages.find((m) => m.id === editingMessageId);
      if (target) {
        target.timestamp = inTs;
        target.text = inText;
      }
    } else {
      state.messages.push({
        id: crypto.randomUUID(),
        timestamp: inTs,
        type: 'incoming',
        text: inText
      });
    }
    document.getElementById('in-message-text').value = '';
  }

  resetEditMode();
  saveState();
  renderAll();
  editorModal.classList.add('hidden');
});

document.getElementById('btn-clear-all').addEventListener('click', () => {
  state.messages = [];
  resetEditMode();
  saveState();
  renderAll();
});

document.getElementById('btn-reset-default').addEventListener('click', () => {
  state = structuredClone(DEFAULT_DATA);
  resetEditMode();
  saveState();
  renderAll();
  editorModal.classList.add('hidden');
});

loadState();
