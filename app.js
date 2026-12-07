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

if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist();
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js');
  });
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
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
  } catch {
    renderAll();
  }
}

async function saveState() {
  const db = await openDB();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  tx.objectStore(STORE_NAME).put(state);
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

function formatTime24(dayId, hourInputId, minInputId) {
  const day = document.getElementById(dayId).value.trim();
  let h = parseInt(document.getElementById(hourInputId).value, 10);
  let m = parseInt(document.getElementById(minInputId).value, 10);

  if (isNaN(h) || h < 0) h = 0;
  if (h > 23) h = 23;
  if (isNaN(m) || m < 0) m = 0;
  if (m > 59) m = 59;

  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const clock = `${hh}:${mm}`;

  return day ? `${day} • ${clock}` : clock;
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
    item.className = `conv-item ${msg.type}`;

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

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-del-item';
    delBtn.type = 'button';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', () => {
      state.messages = state.messages.filter((m) => m.id !== msg.id);
      saveState();
      renderAll();
    });

    item.appendChild(info);
    item.appendChild(delBtn);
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
  saveState();
});

document.getElementById('btn-send-or-mic').addEventListener('click', () => {
  const text = chatInput.value.trim();
  if (!text) return;
  state.messages.push({
    id: crypto.randomUUID(),
    timestamp: '',
    type: 'outgoing',
    text
  });
  state.draft = '';
  chatInput.value = '';
  updateComposerButtons('');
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
  renderConversationListInModal();
  editorModal.classList.remove('hidden');
});

document.getElementById('btn-close-editor').addEventListener('click', () => {
  const num = formatIndonesianPhone(contactInput.value);
  if (num) state.contactNumber = num;
  saveState();
  renderAll();
  editorModal.classList.add('hidden');
});

document.getElementById('btn-quick-cancel').addEventListener('click', () => {
  document.getElementById('in-message-text').value = 'Cancel';
});

document.getElementById('btn-add-outgoing').addEventListener('click', () => {
  const text = document.getElementById('out-message-text').value.trim();
  if (!text) return;
  state.messages.push({
    id: crypto.randomUUID(),
    timestamp: formatTime24('out-day-select', 'out-hour', 'out-minute'),
    type: 'outgoing',
    text
  });
  document.getElementById('out-message-text').value = '';
  saveState();
  renderAll();
});

document.getElementById('btn-add-incoming').addEventListener('click', () => {
  const text = document.getElementById('in-message-text').value.trim();
  if (!text) return;
  state.messages.push({
    id: crypto.randomUUID(),
    timestamp: formatTime24('in-day-select', 'in-hour', 'in-minute'),
    type: 'incoming',
    text
  });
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
    state.messages.push({
      id: crypto.randomUUID(),
      timestamp: formatTime24('out-day-select', 'out-hour', 'out-minute'),
      type: 'outgoing',
      text: outText
    });
    document.getElementById('out-message-text').value = '';
  }

  if (inText) {
    state.messages.push({
      id: crypto.randomUUID(),
      timestamp: formatTime24('in-day-select', 'in-hour', 'in-minute'),
      type: 'incoming',
      text: inText
    });
    document.getElementById('in-message-text').value = '';
  }

  saveState();
  renderAll();
  editorModal.classList.add('hidden');
});

document.getElementById('btn-clear-all').addEventListener('click', () => {
  state.messages = [];
  saveState();
  renderAll();
});

document.getElementById('btn-reset-default').addEventListener('click', () => {
  state = structuredClone(DEFAULT_DATA);
  saveState();
  renderAll();
  editorModal.classList.add('hidden');
});

loadState();

