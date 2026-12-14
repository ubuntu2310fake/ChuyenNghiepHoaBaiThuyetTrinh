const LETTERS = ['A', 'B', 'C', 'D'];
let ws = null;

const obsPlayersBadge = document.getElementById('obsPlayersBadge');
const obsAnsweredBadge = document.getElementById('obsAnsweredBadge');
const obsStatusBadge = document.getElementById('obsStatusBadge');

const obsClosedState = document.getElementById('obsClosedState');
const obsClosedTitle = document.getElementById('obsClosedTitle');
const obsClosedDesc = document.getElementById('obsClosedDesc');

const obsQuestionState = document.getElementById('obsQuestionState');
const obsQNumber = document.getElementById('obsQNumber');
const obsRevealTag = document.getElementById('obsRevealTag');
const obsQText = document.getElementById('obsQText');
const obsOptionsGrid = document.getElementById('obsOptionsGrid');
const obsExplanation = document.getElementById('obsExplanation');
const obsLeaderboard = document.getElementById('obsLeaderboard');
const obsMeaningfulMessage = document.getElementById('obsMeaningfulMessage');

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'register_channel', channel: 'obs' }));
  });

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'obs_state') {
      renderObsState(msg);
    }
  });

  ws.addEventListener('close', () => {
    setTimeout(connectWS, 1500);
  });
}

function renderObsState(state) {
  obsPlayersBadge.textContent = `👥 ${state.totalPlayers} người chơi`;
  obsAnsweredBadge.textContent = `✍️ ${state.answeredCount} / ${state.totalPlayers} đã trả lời`;
  obsMeaningfulMessage.textContent = state.meaningfulMessage;

  const statusLabels = {
    CLOSED: { text: 'Phòng chờ', cls: 'wui-badge wui-badge-warning' },
    OPEN: { text: 'Đang trả lời', cls: 'wui-badge wui-badge-success' },
    REVEAL: { text: 'Chiếu đáp án', cls: 'wui-badge wui-badge-pink' },
    FINISHED: { text: 'Vinh danh chung cuộc', cls: 'wui-badge wui-badge-pink' },
  };
  const st = statusLabels[state.gameStatus] || statusLabels.CLOSED;
  obsStatusBadge.textContent = st.text;
  obsStatusBadge.className = st.cls;

  if (state.gameStatus === 'CLOSED') {
    obsClosedState.classList.remove('hidden');
    obsQuestionState.classList.add('hidden');
    obsClosedTitle.textContent = 'Chào mừng đến với "Ai Là Lốp Trưởng?"';
    obsClosedDesc.textContent =
      'Hãy truy cập bằng điện thoại để nhập tên, chọn vai diễn của bạn và chuẩn bị trả lời 15 câu hỏi tình yêu!';
  } else if (state.gameStatus === 'FINISHED') {
    obsClosedState.classList.remove('hidden');
    obsQuestionState.classList.add('hidden');
    const top1 = state.leaderboard[0];
    obsClosedTitle.textContent = top1
      ? `🏆 Vinh danh: ${top1.name} (${top1.role})`
      : 'Trò chơi đã kết thúc!';
    obsClosedDesc.textContent = top1
      ? `Xuất sắc dẫn đầu với ${top1.score} điểm! Cảm ơn tất cả mọi người đã tham gia hành trình "Ai là lốp trưởng?".`
      : 'Cảm ơn tất cả mọi người đã tham gia!';
  } else {
    obsClosedState.classList.add('hidden');
    obsQuestionState.classList.remove('hidden');

    const q = state.question;
    if (q) {
      const isRevealed = state.gameStatus === 'REVEAL';
      obsQNumber.textContent = `Câu ${state.currentIndex + 1} / ${state.totalQuestions}`;
      obsRevealTag.classList.toggle('hidden', !isRevealed);
      obsQText.textContent = q.question;

      const totalVotes = (q.stats || []).reduce((a, b) => a + b, 0);
      obsOptionsGrid.innerHTML = q.options
        .map((opt, idx) => {
          const count = q.stats ? q.stats[idx] : 0;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const isCorrect = isRevealed && q.correctIndex === idx;
          const isDimmed = isRevealed && q.correctIndex !== null && q.correctIndex !== idx;

          return `
            <div class="obs-opt-card ${isCorrect ? 'correct' : ''} ${isDimmed ? 'dimmed' : ''}">
              <div class="obs-opt-head">
                <span class="obs-opt-letter">${LETTERS[idx]}</span>
                <span class="wui-badge ${isCorrect ? 'wui-badge-success' : 'wui-badge-pink'}">
                  ${count} chọn (${pct}%)
                </span>
              </div>
              <div class="obs-opt-body">${escapeHtml(opt)}</div>
              <div class="obs-opt-bar-bg">
                <div class="obs-opt-bar-fill" style="width: ${pct}%;"></div>
              </div>
            </div>
          `;
        })
        .join('');

      if (isRevealed && q.explanation) {
        obsExplanation.textContent = `💡 Ý nghĩa: ${q.explanation}`;
        obsExplanation.classList.remove('hidden');
      } else {
        obsExplanation.classList.add('hidden');
      }
    }
  }

  // Render BXH Lốp trưởng
  if (state.leaderboard.length === 0) {
    obsLeaderboard.innerHTML = `
      <div style="text-align: center; padding: 40px 16px; color: var(--wui-text-muted); font-size: 14px;">
        Đang chờ các lốp trưởng tham gia...
      </div>
    `;
  } else {
    obsLeaderboard.innerHTML = state.leaderboard
      .map((p, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
        const topClass = idx === 0 ? 'top-1' : idx === 1 ? 'top-2' : idx === 2 ? 'top-3' : '';
        return `
          <div class="obs-lb-row ${topClass}">
            <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
              <div style="font-size: 18px; font-weight: 800; width: 32px; text-align: center; flex-shrink: 0;">
                ${medal}
              </div>
              <img class="obs-lb-avatar" src="${p.avatar}" alt="" />
              <div style="min-width: 0;">
                <div style="font-size: 15.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                  ${escapeHtml(p.name)}
                </div>
                <div style="font-size: 12.5px; color: var(--wui-text-secondary); display: flex; align-items: center; gap: 6px;">
                  <span>${escapeHtml(p.role)}</span>
                  <span>•</span>
                  <span>${p.answeredCurrent ? '✅ Đã chọn' : '⏳ Đang nghĩ'}</span>
                </div>
              </div>
            </div>
            <div style="font-size: 18px; font-weight: 800; color: var(--wui-accent); flex-shrink: 0;">
              ${p.score}đ
            </div>
          </div>
        `;
      })
      .join('');
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

connectWS();
