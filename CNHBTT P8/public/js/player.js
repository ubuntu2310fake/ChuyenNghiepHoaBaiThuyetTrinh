const ROLES = [
  {
    value: 'Lốp trưởng',
    label: 'Lốp trưởng',
    avatar: '/assets/loptruong.jpg',
    desc: 'Luôn túc trực 24/7, tận tụy hết lòng dù chưa có danh phận chính thức.',
  },
  {
    value: 'Lốp phó',
    label: 'Lốp phó',
    avatar: '/assets/loppho.jpg',
    desc: 'Âm thầm thả tim story, sẵn sàng tiếp sức cho lốp trưởng khi cần.',
  },
  {
    value: 'Người yêu',
    label: 'Người yêu',
    avatar: '/assets/ngyeu.jpg',
    desc: 'Nhân vật chính được ưu tiên số một và nắm giữ chìa khóa trái tim.',
  },
];

const LETTERS = ['A', 'B', 'C', 'D'];
let selectedRole = 'Lốp trưởng';
let ws = null;
let myPlayerId = sessionStorage.getItem('ailaloptruong_player_id') || null;
let lastState = null;

const joinSection = document.getElementById('joinSection');
const gameSection = document.getElementById('gameSection');
const playerNameInput = document.getElementById('playerNameInput');
const joinBtn = document.getElementById('joinBtn');
const joinError = document.getElementById('joinError');
const rolePreviewImg = document.getElementById('rolePreviewImg');
const rolePreviewTitle = document.getElementById('rolePreviewTitle');
const rolePreviewDesc = document.getElementById('rolePreviewDesc');
const wsIdLabel = document.getElementById('wsIdLabel');

const myAvatar = document.getElementById('myAvatar');
const myName = document.getElementById('myName');
const myRoleBadge = document.getElementById('myRoleBadge');
const myRankText = document.getElementById('myRankText');
const myScore = document.getElementById('myScore');

const waitingCard = document.getElementById('waitingCard');
const waitingTitle = document.getElementById('waitingTitle');
const waitingDesc = document.getElementById('waitingDesc');

const questionCard = document.getElementById('questionCard');
const qNumberBadge = document.getElementById('qNumberBadge');
const qStatusBadge = document.getElementById('qStatusBadge');
const qText = document.getElementById('qText');
const optionsList = document.getElementById('optionsList');
const resultBanner = document.getElementById('resultBanner');
const explanationBox = document.getElementById('explanationBox');

// Custom Dropdown Win11 cho chọn vai
const roleDropdown = new WuiDropdown('#roleDropdown', {
  items: ROLES,
  value: selectedRole,
  onChange: (val, item) => {
    selectedRole = val;
    if (item) {
      rolePreviewImg.src = item.avatar;
      rolePreviewTitle.textContent = item.label;
      rolePreviewDesc.textContent = item.desc;
    }
  },
});

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.addEventListener('open', () => {
    ws.send(
      JSON.stringify({
        type: 'register_channel',
        channel: 'player',
        playerId: myPlayerId,
      })
    );
  });

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'connected') {
      wsIdLabel.textContent = msg.wsId.slice(0, 8) + '...';
      return;
    }

    if (msg.type === 'error') {
      joinError.textContent = msg.message;
      joinError.classList.remove('hidden');
      return;
    }

    if (msg.type === 'kicked') {
      sessionStorage.removeItem('ailaloptruong_player_id');
      myPlayerId = null;
      joinSection.classList.remove('hidden');
      gameSection.classList.add('hidden');
      joinError.textContent = msg.message;
      joinError.classList.remove('hidden');
      return;
    }

    if (msg.type === 'player_state') {
      wsIdLabel.textContent = msg.wsId.slice(0, 8) + '...';
      lastState = msg;
      renderPlayerState(msg);
    }
  });

  ws.addEventListener('close', () => {
    wsIdLabel.textContent = 'Mất kết nối, đang thử lại...';
    setTimeout(connectWS, 1500);
  });
}

function renderPlayerState(state) {
  if (!state.player) {
    joinSection.classList.remove('hidden');
    gameSection.classList.add('hidden');
    return;
  }

  myPlayerId = state.player.playerId;
  sessionStorage.setItem('ailaloptruong_player_id', myPlayerId);

  joinSection.classList.add('hidden');
  gameSection.classList.remove('hidden');

  myAvatar.src = state.player.avatar;
  myName.textContent = state.player.name;
  myRoleBadge.textContent = state.player.role;
  myRankText.textContent = state.player.rank ? `Hạng #${state.player.rank}` : 'Hạng #--';
  myScore.textContent = state.player.score;

  if (state.gameStatus === 'CLOSED') {
    waitingCard.classList.remove('hidden');
    questionCard.classList.add('hidden');
    waitingTitle.textContent = 'Phòng chờ tình yêu';
    waitingDesc.textContent = 'Game đang tạm đóng. Chờ quản trị viên mở game nhé!';
    return;
  }

  if (state.gameStatus === 'FINISHED') {
    waitingCard.classList.remove('hidden');
    questionCard.classList.add('hidden');
    waitingTitle.textContent = 'Trò chơi đã kết thúc!';
    waitingDesc.textContent = `Chúc mừng ${state.player.name} (${state.player.role}) đạt ${state.player.score} điểm — Hạng #${state.player.rank || 1}. Hãy nhìn lên màn hình TV để xem vinh danh và thông điệp nhé!`;
    return;
  }

  // Đang OPEN hoặc REVEAL
  waitingCard.classList.add('hidden');
  questionCard.classList.remove('hidden');

  const q = state.question;
  if (!q) return;

  qNumberBadge.textContent = `Câu ${state.currentIndex + 1} / ${state.totalQuestions}`;

  const isRevealed = state.gameStatus === 'REVEAL';
  if (isRevealed) {
    qStatusBadge.textContent = 'Đã chốt đáp án';
    qStatusBadge.className = 'wui-badge wui-badge-success';
  } else if (state.player.myAnswer !== null) {
    qStatusBadge.textContent = 'Đã chọn đáp án';
    qStatusBadge.className = 'wui-badge wui-badge-pink';
  } else {
    qStatusBadge.textContent = 'Đang mở trả lời';
    qStatusBadge.className = 'wui-badge wui-badge-warning';
  }

  qText.textContent = q.question;

  optionsList.innerHTML = '';
  q.options.forEach((optText, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'option-btn';

    const isSelected = state.player.myAnswer === idx;
    if (isSelected) btn.classList.add('selected');

    if (isRevealed && q.correctIndex !== null) {
      if (idx === q.correctIndex) {
        btn.classList.add('correct');
      } else if (isSelected && idx !== q.correctIndex) {
        btn.classList.add('wrong');
      }
      btn.disabled = true;
    }

    btn.innerHTML = `
      <span class="option-letter">${LETTERS[idx]}</span>
      <span>${escapeHtml(optText)}</span>
    `;

    btn.addEventListener('click', () => {
      if (state.gameStatus !== 'OPEN') return;
      ws.send(
        JSON.stringify({
          type: 'player_answer',
          optionIndex: idx,
        })
      );
    });

    optionsList.appendChild(btn);
  });

  if (isRevealed) {
    const res = state.player.lastResult;
    if (res && res.questionId === q.id) {
      resultBanner.classList.remove('hidden');
      if (res.isCorrect) {
        resultBanner.className = 'wui-badge wui-badge-success';
        resultBanner.textContent = `Chính xác! Bạn được cộng +${res.pointsEarned} điểm`;
      } else {
        resultBanner.className = 'wui-badge wui-badge-danger';
        resultBanner.textContent = state.player.myAnswer === null
          ? 'Bạn chưa chọn đáp án cho câu này (+0 điểm)'
          : 'Chưa chính xác rồi! (+0 điểm)';
      }
    } else {
      resultBanner.classList.add('hidden');
    }

    if (q.explanation) {
      explanationBox.textContent = `💡 ${q.explanation}`;
      explanationBox.classList.remove('hidden');
    } else {
      explanationBox.classList.add('hidden');
    }
  } else {
    resultBanner.classList.add('hidden');
    explanationBox.classList.add('hidden');
  }
}

function handleJoin() {
  const name = playerNameInput.value.trim();
  if (!name) {
    joinError.textContent = 'Vui lòng nhập tên của lốp trưởng vào đây!';
    joinError.classList.remove('hidden');
    playerNameInput.focus();
    return;
  }
  joinError.classList.add('hidden');
  ws.send(
    JSON.stringify({
      type: 'player_join',
      name,
      role: selectedRole,
    })
  );
}

joinBtn.addEventListener('click', handleJoin);
playerNameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleJoin();
});

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

connectWS();
