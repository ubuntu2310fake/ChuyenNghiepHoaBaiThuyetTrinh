const LETTERS = ['A', 'B', 'C', 'D'];
let ws = null;
let isAuthenticated = false;
let currentState = null;

const pinSection = document.getElementById('pinSection');
const dashboardSection = document.getElementById('dashboardSection');
const pinInput = document.getElementById('pinInput');
const pinSubmitBtn = document.getElementById('pinSubmitBtn');
const pinError = document.getElementById('pinError');
const adminWsId = document.getElementById('adminWsId');

const gameStatusBadge = document.getElementById('gameStatusBadge');
const qCounterBadge = document.getElementById('qCounterBadge');
const adminQText = document.getElementById('adminQText');
const adminOptionsStats = document.getElementById('adminOptionsStats');
const adminExplanation = document.getElementById('adminExplanation');
const adminLeaderboard = document.getElementById('adminLeaderboard');
const playerCountBadge = document.getElementById('playerCountBadge');

const questionDropdown = new WuiDropdown('#questionDropdown', {
  items: [],
  placeholder: 'Chọn câu hỏi...',
  onChange: (val) => {
    if (!isAuthenticated) return;
    ws.send(JSON.stringify({ type: 'admin_select_question', index: Number(val) }));
  },
});

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'register_channel', channel: 'admin' }));
    const savedPin = sessionStorage.getItem('ailaloptruong_admin_pin');
    if (savedPin) {
      ws.send(JSON.stringify({ type: 'admin_auth', pin: savedPin }));
    }
  });

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'connected') {
      adminWsId.textContent = msg.wsId.slice(0, 8) + '...';
      return;
    }

    if (msg.type === 'admin_auth_ok') {
      isAuthenticated = true;
      adminWsId.textContent = msg.wsId.slice(0, 8) + '...';
      pinSection.classList.add('hidden');
      dashboardSection.classList.remove('hidden');
      pinError.classList.add('hidden');
      return;
    }

    if (msg.type === 'admin_auth_fail') {
      isAuthenticated = false;
      sessionStorage.removeItem('ailaloptruong_admin_pin');
      pinError.textContent = msg.message || 'Mã PIN sai!';
      pinError.classList.remove('hidden');
      return;
    }

    if (msg.type === 'admin_state') {
      currentState = msg;
      renderAdminState(msg);
    }
  });

  ws.addEventListener('close', () => {
    setTimeout(connectWS, 1500);
  });
}

function submitPin() {
  const pin = pinInput.value.trim();
  if (!pin) return;
  sessionStorage.setItem('ailaloptruong_admin_pin', pin);
  ws.send(JSON.stringify({ type: 'admin_auth', pin }));
}

pinSubmitBtn.addEventListener('click', submitPin);
pinInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitPin();
});

function renderAdminState(state) {
  const statusMap = {
    CLOSED: { text: 'Đang đóng', cls: 'wui-badge wui-badge-warning' },
    OPEN: { text: 'Đang mở câu hỏi', cls: 'wui-badge wui-badge-success' },
    REVEAL: { text: 'Đã chiếu đáp án', cls: 'wui-badge wui-badge-pink' },
    FINISHED: { text: 'Đã kết thúc', cls: 'wui-badge wui-badge-pink' },
  };
  const st = statusMap[state.gameStatus] || statusMap.CLOSED;
  gameStatusBadge.textContent = st.text;
  gameStatusBadge.className = st.cls;

  qCounterBadge.textContent = `Câu ${state.currentIndex + 1} / ${state.totalQuestions}`;

  // Cập nhật Custom Dropdown danh sách câu hỏi
  const qItems = state.questions.map((q) => ({
    value: q.index,
    label: `Câu ${q.index + 1}: ${q.question.slice(0, 52)}${q.question.length > 52 ? '...' : ''}${q.confirmed ? ' ✓' : ''}`,
  }));
  questionDropdown.setItems(qItems, state.currentIndex);

  const curQ = state.questions[state.currentIndex];
  if (curQ) {
    adminQText.textContent = curQ.question;
    adminExplanation.textContent = `💡 Giải thích: ${curQ.explanation}`;

    const totalVotes = state.currentStats.reduce((a, b) => a + b, 0);
    adminOptionsStats.innerHTML = curQ.options
      .map((opt, idx) => {
        const count = state.currentStats[idx] || 0;
        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
        const isCorrect = idx === curQ.correctIndex;
        return `
          <div class="opt-stat-row ${isCorrect ? 'is-correct' : ''}">
            <span><strong>${LETTERS[idx]}.</strong> ${escapeHtml(opt)} ${isCorrect ? '✓' : ''}</span>
            <span class="wui-badge ${isCorrect ? 'wui-badge-success' : 'wui-badge-pink'}">${count} (${pct}%)</span>
          </div>
        `;
      })
      .join('');
  }

  // Render BXH
  playerCountBadge.textContent = `${state.leaderboard.length} người chơi`;
  if (state.leaderboard.length === 0) {
    adminLeaderboard.innerHTML = `
      <div style="text-align:center; padding: 28px; color: var(--wui-text-muted); font-size: 13.5px;">
        Chưa có người chơi nào tham gia.
      </div>
    `;
  } else {
    adminLeaderboard.innerHTML = state.leaderboard
      .map((p, idx) => `
        <div class="lb-item">
          <div class="lb-left">
            <div class="lb-rank">${idx + 1}</div>
            <img class="lb-avatar" src="${p.avatar}" alt="" />
            <div style="min-width: 0;">
              <div class="lb-name">${escapeHtml(p.name)}</div>
              <div class="lb-sub">
                <span>${escapeHtml(p.role)}</span>
                <span>•</span>
                <span>${p.online ? '🟢 Online' : '⚪ Offline'}</span>
                <span>•</span>
                <span>${p.answeredCurrent ? '✅ Đã chọn' : '⏳ Chưa chọn'}</span>
                <span>•</span>
                <code>WS:${p.wsId ? p.wsId.slice(0, 6) : '--'}</code>
              </div>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
            <strong style="font-size:15px; color: var(--wui-accent);">${p.score}đ</strong>
            <button type="button" class="wui-button wui-button-small" onclick="kickPlayer('${p.playerId}')" title="Xóa khỏi phòng">✕</button>
          </div>
        </div>
      `)
      .join('');
  }
}

window.kickPlayer = function (playerId) {
  if (!isAuthenticated) return;
  ws.send(JSON.stringify({ type: 'admin_kick_player', playerId }));
};

document.getElementById('openGameBtn').addEventListener('click', () => {
  ws.send(JSON.stringify({ type: 'admin_open_game' }));
});

document.getElementById('closeGameBtn').addEventListener('click', () => {
  ws.send(JSON.stringify({ type: 'admin_close_game' }));
});

document.getElementById('finishGameBtn').addEventListener('click', () => {
  ws.send(JSON.stringify({ type: 'admin_finish_game' }));
});

document.getElementById('resetGameBtn').addEventListener('click', () => {
  if (confirm('Bạn có chắc muốn reset điểm và câu trả lời của tất cả người chơi?')) {
    ws.send(JSON.stringify({ type: 'admin_reset_game' }));
  }
});

document.getElementById('prevQBtn').addEventListener('click', () => {
  ws.send(JSON.stringify({ type: 'admin_prev_question' }));
});

document.getElementById('nextQBtn').addEventListener('click', () => {
  ws.send(JSON.stringify({ type: 'admin_next_question' }));
});

document.getElementById('confirmAnswerBtn').addEventListener('click', () => {
  ws.send(JSON.stringify({ type: 'admin_confirm_answer' }));
});

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

connectWS();
