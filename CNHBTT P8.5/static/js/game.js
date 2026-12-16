/**
 * Minigame 3D FPS Minecraft-style (Three.js + WebSocket riêng mỗi máy)
 */
(function () {
  const qs = (id) => document.getElementById(id);

  // Trạng thái người chơi & WebSocket
  let ws = null;
  let playerId = null;
  let machineId = localStorage.getItem('mc3d_machine_id');
  if (!machineId) {
    machineId = 'PC-' + Math.random().toString(36).substring(2, 8).toUpperCase();
    localStorage.setItem('mc3d_machine_id', machineId);
  }

  let selectedChar = 'steve';
  let playerName = '';
  let questions = [];
  let currentQuestIndex = 0; // 0..4
  let questAccepted = false;
  let questKills = 0;
  let totalKills = 0;
  let score = 0;
  let hp = 100;
  let gameFinished = false;
  let isQuestionOpen = false;

  // Three.js core
  let scene, camera, renderer;
  let textures;
  let colliders = [];
  let npcGroup, npcRing;
  let monsters = [];
  let bullets = [];
  let particles = [];
  let weaponGroup, handMesh, swordMesh, gunMesh, knifeMesh;
  let activeWeapon = 'sword'; // sword | gun | knife
  let attackAnim = 0;
  let attackCooldown = 0;

  // Điều khiển FPS
  let isLocked = false;
  const keys = {};
  let yaw = 0;
  let pitch = 0;
  let velocityY = 0;
  let onGround = true;
  const PLAYER_HEIGHT = 1.7;
  const PLAYER_RADIUS = 0.45;

  // Khởi tạo màn hình chọn nhân vật WinUI 3
  function initLobby() {
    const cards = document.querySelectorAll('.char-card');
    cards.forEach((card) => {
      card.addEventListener('click', () => {
        cards.forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
        selectedChar = card.dataset.char;
      });
    });

    // Custom Dropdown chọn chất lượng đồ họa (không dùng <select> trình duyệt)
    const qualityDropdown = WinUI.initDropdown(
      qs('quality-dropdown'),
      [
        { value: 'ultra_light', label: 'Siêu nhẹ (Khuyên dùng thử nghiệm)' },
        { value: 'standard', label: 'Tiêu chuẩn (Có đổ bóng nhẹ)' }
      ],
      'ultra_light',
      () => {}
    );

    qs('btn-start-game').addEventListener('click', () => {
      const nameVal = qs('player-name-input').value.trim();
      if (!nameVal) {
        WinUI.toast('Vui lòng nhập tên nhân vật của bạn!', 'warning');
        qs('player-name-input').focus();
        return;
      }
      playerName = nameVal;
      const quality = qualityDropdown.getValue();
      startGame(quality);
    });
  }

  function connectWebSocket() {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(`${proto}${location.host}/ws/player`);

    ws.onopen = () => {
      qs('ws-status-badge').className = 'wui-badge wui-badge-success';
      qs('ws-status-badge').textContent = 'WebSocket: Đã kết nối riêng';
      ws.send(
        JSON.stringify({
          type: 'join',
          name: playerName,
          character: selectedChar,
          machine_id: machineId
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'welcome') {
          playerId = data.player_id;
          questions = data.questions || [];
          qs('ws-thread-info').textContent = `ID: ${playerId} • Luồng: ${data.ws_thread}`;
          updateQuestHUD();
        } else if (data.type === 'answer_result') {
          score = data.total_score;
          qs('hud-score').textContent = score;
          if (data.is_correct) {
            WinUI.toast(`Chính xác! +${data.points_earned} điểm`, 'success');
          } else {
            WinUI.toast(
              `Chưa đúng (Đáp án: ${data.correct}). +${data.points_earned} điểm nỗ lực`,
              'warning'
            );
          }
          advanceNextQuest();
        }
      } catch (e) {
        console.error(e);
      }
    };

    ws.onclose = () => {
      qs('ws-status-badge').className = 'wui-badge wui-badge-danger';
      qs('ws-status-badge').textContent = 'Mất kết nối WS';
    };
  }

  function sendStateUpdate(statusText) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const q = questions[currentQuestIndex];
    ws.send(
      JSON.stringify({
        type: 'state_update',
        score,
        kills: totalKills,
        current_quest: Math.min(currentQuestIndex + 1, questions.length || 5),
        completed_quests: gameFinished ? questions.length : currentQuestIndex,
        quest_progress: questKills,
        quest_target: q ? q.target_kills : 2,
        weapon: activeWeapon,
        hp,
        pos: {
          x: Number(camera.position.x.toFixed(2)),
          y: Number(camera.position.y.toFixed(2)),
          z: Number(camera.position.z.toFixed(2))
        },
        yaw: Number(yaw.toFixed(3)),
        pitch: Number(pitch.toFixed(3)),
        status: statusText || (gameFinished ? 'Hoàn thành 5/5' : 'Đang làm NV ' + (currentQuestIndex + 1))
      })
    );
  }

  function startGame(quality) {
    qs('lobby-overlay').style.display = 'none';
    qs('game-hud').style.display = 'block';
    qs('hud-player-name').textContent = `${playerName} (${selectedChar === 'steve' ? 'Steve' : 'Alex'})`;

    connectWebSocket();
    initThreeWorld(quality);
    initControls();
    animate();

    // Gửi trạng thái thời gian thực mỗi 180ms qua luồng WebSocket riêng để OBS xem mượt
    setInterval(() => {
      if (camera) sendStateUpdate();
    }, 180);
  }

  function initThreeWorld(quality) {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87ceeb);
    scene.fog = new THREE.Fog(0x87ceeb, 28, 78);

    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(0, PLAYER_HEIGHT, 20);

    renderer = new THREE.WebGLRenderer({ antialias: quality === 'standard', powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'ultra_light' ? 1 : 1.5));
    qs('canvas-container').appendChild(renderer.domElement);

    // Ánh sáng nhẹ
    const hemi = new THREE.HemisphereLight(0xffffff, 0x446633, 0.85);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xfff5e0, 0.75);
    dir.position.set(20, 35, 15);
    scene.add(dir);

    textures = MCTextures.createAll();

    // Mặt đất cỏ
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(110, 110),
      new THREE.MeshLambertMaterial({ map: textures.grassTop })
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    // Con đường đá cuội chạy dọc
    const road = new THREE.Mesh(
      new THREE.BoxGeometry(6, 0.08, 65),
      new THREE.MeshLambertMaterial({ map: textures.cobble })
    );
    road.position.set(0, 0.04, -5);
    scene.add(road);

    // Đường ngang quảng trường
    const plaza = new THREE.Mesh(
      new THREE.BoxGeometry(26, 0.09, 10),
      new THREE.MeshLambertMaterial({ map: textures.cobble })
    );
    plaza.position.set(0, 0.045, -8);
    scene.add(plaza);

    // Tạo một vài tòa nhà Minecraft
    buildHouse(-10, 8, 7, 5, 7, textures.wood, textures.brick);   // Nhà gỗ
    buildHouse(10, 10, 6, 5, 6, textures.brick, textures.wood);    // Xưởng rèn
    buildHouse(-11, -14, 8, 8, 8, textures.cobble, textures.wood); // Tháp canh đá
    buildHouse(11, -15, 7, 6, 7, textures.wood, textures.cobble);  // Kho làng

    // Cây khối vuông trang trí
    buildTree(-5.5, 16);
    buildTree(6, 17);
    buildTree(-16, -2);
    buildTree(16, -3);
    buildTree(0, -25);

    // Tạo NPC Villager Minecraft đứng cạnh đường
    buildNPCVillager(4.3, 6.5);

    // Tạo vũ khí góc nhìn thứ nhất gắn vào camera
    buildFirstPersonWeapon();
    scene.add(camera);

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  function buildHouse(x, z, w, h, d, wallTex, roofTex) {
    const group = new THREE.Group();
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ map: wallTex })
    );
    wall.position.set(x, h / 2, z);
    group.add(wall);

    // Mái nhà
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.8, 0.8, d + 0.8),
      new THREE.MeshLambertMaterial({ map: roofTex })
    );
    roof.position.set(x, h + 0.4, z);
    group.add(roof);

    // Cửa sổ kính mặt hướng về đường
    const winMat = new THREE.MeshLambertMaterial({ map: textures.glass });
    const win1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 0.15), winMat);
    win1.position.set(x + (x < 0 ? w / 2 : -w / 2), 2.4, z);
    if (x !== 0) win1.rotation.y = Math.PI / 2;
    group.add(win1);

    scene.add(group);
    colliders.push({
      minX: x - w / 2 - PLAYER_RADIUS,
      maxX: x + w / 2 + PLAYER_RADIUS,
      minZ: z - d / 2 - PLAYER_RADIUS,
      maxZ: z + d / 2 + PLAYER_RADIUS
    });
  }

  function buildTree(x, z) {
    const trunk = new THREE.Mesh(
      new THREE.BoxGeometry(1, 3.5, 1),
      new THREE.MeshLambertMaterial({ map: textures.log })
    );
    trunk.position.set(x, 1.75, z);
    scene.add(trunk);

    const leaves = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 2.6, 3.2),
      new THREE.MeshLambertMaterial({ map: textures.leaf })
    );
    leaves.position.set(x, 4.3, z);
    scene.add(leaves);

    colliders.push({
      minX: x - 0.5 - PLAYER_RADIUS,
      maxX: x + 0.5 + PLAYER_RADIUS,
      minZ: z - 0.5 - PLAYER_RADIUS,
      maxZ: z + 0.5 + PLAYER_RADIUS
    });
  }

  function buildNPCVillager(x, z) {
    npcGroup = new THREE.Group();
    npcGroup.position.set(x, 0, z);

    // Áo choàng nâu Villager
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.3, 0.6),
      new THREE.MeshLambertMaterial({ color: 0x6b4423 })
    );
    body.position.y = 0.85;
    npcGroup.add(body);

    // Đầu Villager
    const headMats = [
      new THREE.MeshLambertMaterial({ color: 0xbd8b68 }),
      new THREE.MeshLambertMaterial({ color: 0xbd8b68 }),
      new THREE.MeshLambertMaterial({ color: 0xbd8b68 }),
      new THREE.MeshLambertMaterial({ color: 0xbd8b68 }),
      new THREE.MeshLambertMaterial({ map: textures.villagerFace }), // mặt trước (+Z)
      new THREE.MeshLambertMaterial({ color: 0xbd8b68 })
    ];
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.85, 0.75), headMats);
    head.position.y = 1.92;
    npcGroup.add(head);

    // Vòng sáng chỉ dẫn dưới chân NPC
    npcRing = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.15, 24),
      new THREE.MeshBasicMaterial({ color: 0x00a8ff, side: THREE.DoubleSide })
    );
    npcRing.rotation.x = -Math.PI / 2;
    npcRing.position.y = 0.06;
    npcGroup.add(npcRing);

    // Bảng dấu chấm than nổi trên đầu
    const marker = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.55, 0.25),
      new THREE.MeshBasicMaterial({ color: 0xffd700 })
    );
    marker.position.y = 2.9;
    npcGroup.add(marker);

    scene.add(npcGroup);
  }

  function buildFirstPersonWeapon() {
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.42, -0.35, -0.62);

    // Tay nhân vật Steve (áo xanh dương, da rám) hoặc Alex (áo xanh lá, da sáng)
    const skinColor = selectedChar === 'steve' ? 0xc68e68 : 0xf0c0a0;
    const sleeveColor = selectedChar === 'steve' ? 0x00a8cc : 0x569e3d;

    handMesh = new THREE.Group();
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.14, 0.36),
      new THREE.MeshLambertMaterial({ color: skinColor })
    );
    arm.position.set(0.06, -0.08, 0.14);
    const sleeve = new THREE.Mesh(
      new THREE.BoxGeometry(0.15, 0.15, 0.16),
      new THREE.MeshLambertMaterial({ color: sleeveColor })
    );
    sleeve.position.set(0.06, -0.08, 0.28);
    handMesh.add(arm, sleeve);
    weaponGroup.add(handMesh);

    // 1. Kiếm Kim Cương
    swordMesh = new THREE.Group();
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.55, 0.09),
      new THREE.MeshLambertMaterial({ color: 0x3de3e8 })
    );
    blade.position.y = 0.25;
    const guard = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.05, 0.11),
      new THREE.MeshLambertMaterial({ color: 0x3b2614 })
    );
    swordMesh.add(blade, guard);
    swordMesh.rotation.set(-0.35, 0.2, -0.15);
    weaponGroup.add(swordMesh);

    // 2. Súng Lục Khối
    gunMesh = new THREE.Group();
    const barrel = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.1, 0.42),
      new THREE.MeshLambertMaterial({ color: 0x333333 })
    );
    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.18, 0.1),
      new THREE.MeshLambertMaterial({ color: 0x5c3c20 })
    );
    grip.position.set(0, -0.1, 0.12);
    gunMesh.add(barrel, grip);
    gunMesh.visible = false;
    weaponGroup.add(gunMesh);

    // 3. Dao Găm
    knifeMesh = new THREE.Group();
    const kBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.28, 0.06),
      new THREE.MeshLambertMaterial({ color: 0xd9e2ec })
    );
    kBlade.position.y = 0.14;
    const kHandle = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.12, 0.07),
      new THREE.MeshLambertMaterial({ color: 0x222222 })
    );
    kHandle.position.y = -0.04;
    knifeMesh.add(kBlade, kHandle);
    knifeMesh.rotation.set(-0.5, 0.1, -0.2);
    knifeMesh.visible = false;
    weaponGroup.add(knifeMesh);

    camera.add(weaponGroup);
  }

  function switchWeapon(w) {
    activeWeapon = w;
    swordMesh.visible = w === 'sword';
    gunMesh.visible = w === 'gun';
    knifeMesh.visible = w === 'knife';
    document.querySelectorAll('.weapon-slot').forEach((el) => {
      el.classList.toggle('active', el.dataset.weapon === w);
    });
  }

  function spawnMonstersForQuest(count) {
    // Xóa quái cũ nếu còn
    monsters.forEach((m) => scene.remove(m.mesh));
    monsters = [];

    for (let i = 0; i < count; i++) {
      const mGroup = new THREE.Group();
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const dist = 10 + Math.random() * 8;
      const sx = Math.max(-18, Math.min(18, Math.cos(angle) * dist));
      const sz = Math.max(-22, Math.min(10, -6 + Math.sin(angle) * dist));
      mGroup.position.set(sx, 0, sz);

      const torso = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 1.25, 0.5),
        new THREE.MeshLambertMaterial({ color: 0x2b6cb0 })
      );
      torso.position.y = 0.85;
      mGroup.add(torso);

      const headMats = [
        new THREE.MeshLambertMaterial({ color: 0x4e7d3e }),
        new THREE.MeshLambertMaterial({ color: 0x4e7d3e }),
        new THREE.MeshLambertMaterial({ color: 0x4e7d3e }),
        new THREE.MeshLambertMaterial({ color: 0x4e7d3e }),
        new THREE.MeshLambertMaterial({ map: textures.zombieFace }),
        new THREE.MeshLambertMaterial({ color: 0x4e7d3e })
      ];
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), headMats);
      head.position.y = 1.85;
      mGroup.add(head);

      // Thanh máu trên đầu quái
      const hpBg = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 0.12),
        new THREE.MeshBasicMaterial({ color: 0x333333, side: THREE.DoubleSide })
      );
      hpBg.position.y = 2.55;
      const hpBar = new THREE.Mesh(
        new THREE.PlaneGeometry(0.86, 0.09),
        new THREE.MeshBasicMaterial({ color: 0xe53e3e, side: THREE.DoubleSide })
      );
      hpBar.position.y = 2.55;
      hpBar.position.z = 0.01;
      mGroup.add(hpBg, hpBar);

      scene.add(mGroup);
      monsters.push({
        mesh: mGroup,
        hp: 100,
        maxHp: 100,
        hpBar,
        speed: 1.6 + currentQuestIndex * 0.25,
        hitFlash: 0
      });
    }
  }

  function interactWithNPC() {
    if (gameFinished || isQuestionOpen) return;
    if (!npcGroup) return;
    const dist = camera.position.distanceTo(
      new THREE.Vector3(npcGroup.position.x, PLAYER_HEIGHT, npcGroup.position.z)
    );
    if (dist > 5.0) {
      WinUI.toast('Hãy tiến lại gần NPC Dân Làng (khoảng cách < 5m) rồi nhấn E!', 'info');
      return;
    }

    const q = questions[currentQuestIndex];
    if (!q) return;

    if (!questAccepted) {
      questAccepted = true;
      questKills = 0;
      spawnMonstersForQuest(q.target_kills);
      updateQuestHUD();
      sendStateUpdate(`Đang làm NV ${q.id}`);
      WinUI.toast(`Đã nhận ${q.title}! Hãy tiêu diệt ${q.target_kills} quái vật.`, 'success');
    } else if (questKills >= q.target_kills) {
      openQuestionModal(q);
    } else {
      WinUI.toast(
        `Bạn cần hạ thêm ${q.target_kills - questKills} quái vật nữa để trả lời câu hỏi!`,
        'warning'
      );
    }
  }

  function performAttack() {
    if (!isLocked || isQuestionOpen || attackCooldown > 0) return;
    attackAnim = 1.0;

    if (activeWeapon === 'gun') {
      attackCooldown = 0.28;
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      const bullet = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.12, 0.3),
        new THREE.MeshBasicMaterial({ color: 0xffd700 })
      );
      bullet.position.copy(camera.position).addScaledVector(dir, 0.8);
      bullet.quaternion.copy(camera.quaternion);
      scene.add(bullet);
      bullets.push({ mesh: bullet, dir, life: 1.5, damage: 38 });
    } else {
      // Cận chiến: Kiếm (50 dmg, 3.8m) hoặc Dao (34 dmg, 2.9m)
      const isSword = activeWeapon === 'sword';
      attackCooldown = isSword ? 0.35 : 0.18;
      const maxRange = isSword ? 3.8 : 2.9;
      const dmg = isSword ? 50 : 34;

      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      for (let i = monsters.length - 1; i >= 0; i--) {
        const m = monsters[i];
        const toMob = new THREE.Vector3()
          .subVectors(m.mesh.position.clone().add(new THREE.Vector3(0, 1.1, 0)), camera.position);
        const dist = toMob.length();
        if (dist <= maxRange) {
          toMob.normalize();
          if (forward.dot(toMob) > 0.55) {
            damageMonster(i, dmg, forward);
            break;
          }
        }
      }
    }
  }

  function damageMonster(index, dmg, pushDir) {
    const m = monsters[index];
    if (!m) return;
    m.hp -= dmg;
    m.hitFlash = 0.15;
    m.mesh.position.addScaledVector(pushDir, 0.65);

    const ratio = Math.max(0, m.hp / m.maxHp);
    m.hpBar.scale.x = Math.max(0.01, ratio);

    // Hiệu ứng hạt khối
    for (let k = 0; k < 5; k++) {
      const p = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.14),
        new THREE.MeshBasicMaterial({ color: 0x588c46 })
      );
      p.position.copy(m.mesh.position).add(new THREE.Vector3(0, 1.2, 0));
      scene.add(p);
      particles.push({
        mesh: p,
        vel: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 4, (Math.random() - 0.5) * 4),
        life: 0.45
      });
    }

    if (m.hp <= 0) {
      scene.remove(m.mesh);
      monsters.splice(index, 1);
      totalKills += 1;
      questKills += 1;
      score += 20;
      qs('hud-score').textContent = score;
      qs('hud-kills').textContent = totalKills;
      updateQuestHUD();
      sendStateUpdate();

      const q = questions[currentQuestIndex];
      if (questAccepted && q && questKills >= q.target_kills) {
        WinUI.toast('Đã hạ đủ quái! Mở câu hỏi nhiệm vụ...', 'success');
        setTimeout(() => openQuestionModal(q), 450);
      }
    }
  }

  function openQuestionModal(q) {
    if (isQuestionOpen) return;
    isQuestionOpen = true;
    document.exitPointerLock();

    const modal = qs('question-modal');
    qs('q-title').textContent = q.title;
    qs('q-text').textContent = q.question;
    const optsWrap = qs('q-options');
    optsWrap.innerHTML = '';

    let chosenKey = null;
    ['A', 'B', 'C', 'D'].forEach((key) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wui-btn q-opt-btn';
      btn.innerHTML = `<span class="q-opt-key">${key}</span><span>${q.options[key] || ''}</span>`;
      btn.onclick = () => {
        optsWrap.querySelectorAll('.q-opt-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        chosenKey = key;
      };
      optsWrap.appendChild(btn);
    });

    qs('btn-submit-answer').onclick = () => {
      if (!chosenKey) {
        WinUI.toast('Hãy chọn 1 đáp án (A, B, C hoặc D)!', 'warning');
        return;
      }
      modal.classList.remove('show');
      isQuestionOpen = false;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'answer_question',
            quest_id: q.id,
            chosen: chosenKey
          })
        );
      }
    };

    modal.classList.add('show');
  }

  function advanceNextQuest() {
    questAccepted = false;
    questKills = 0;
    if (currentQuestIndex + 1 < questions.length) {
      currentQuestIndex += 1;
      updateQuestHUD();
      sendStateUpdate();
    } else {
      gameFinished = true;
      updateQuestHUD();
      sendStateUpdate('Hoàn thành 5/5');
      WinUI.alertDialog({
        title: 'Chúc mừng hoàn thành Minigame!',
        message: `Bạn đã xuất sắc hoàn thành cả 5 nhiệm vụ với tổng điểm ${score} điểm. Kết quả đã được ghi nhận trên bảng xếp hạng OBS & Admin!`
      });
    }
  }

  function updateQuestHUD() {
    const totalQ = questions.length || 5;
    const completed = gameFinished ? totalQ : currentQuestIndex;
    const pct = Math.round((completed / totalQ) * 100);
    qs('hud-quest-progress-bar').style.width = `${pct}%`;
    qs('hud-quest-step').textContent = `${completed}/${totalQ} Nhiệm vụ`;

    if (gameFinished) {
      qs('hud-quest-title').textContent = 'Đã hoàn thành tất cả 5 nhiệm vụ!';
      qs('hud-quest-desc').textContent = 'Bạn có thể tiếp tục đi dạo khám phá bản đồ.';
      qs('hud-kill-progress-bar').style.width = '100%';
      qs('hud-kill-text').textContent = 'Hoàn tất';
      return;
    }

    const q = questions[currentQuestIndex];
    if (!q) return;
    qs('hud-quest-title').textContent = q.title;

    if (!questAccepted) {
      qs('hud-quest-desc').textContent = 'Lại gần NPC Dân Làng và nhấn [E] để nhận nhiệm vụ.';
      qs('hud-kill-progress-bar').style.width = '0%';
      qs('hud-kill-text').textContent = `Chưa nhận (0/${q.target_kills})`;
    } else {
      qs('hud-quest-desc').textContent = q.description;
      const kPct = Math.min(100, Math.round((questKills / q.target_kills) * 100));
      qs('hud-kill-progress-bar').style.width = `${kPct}%`;
      qs('hud-kill-text').textContent = `Đã hạ: ${questKills} / ${q.target_kills} quái`;
    }
  }

  function initControls() {
    const container = qs('canvas-container');

    container.addEventListener('click', () => {
      if (!isQuestionOpen && !isLocked) {
        container.requestPointerLock();
      } else if (isLocked) {
        performAttack();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      isLocked = document.pointerLockElement === container;
      qs('lock-hint').style.display = isLocked || isQuestionOpen ? 'none' : 'flex';
    });

    document.addEventListener('mousemove', (e) => {
      if (!isLocked) return;
      yaw -= e.movementX * 0.0022;
      pitch -= e.movementY * 0.0022;
      pitch = Math.max(-Math.PI / 2.2, Math.min(Math.PI / 2.2, pitch));
      camera.rotation.order = 'YXZ';
      camera.rotation.y = yaw;
      camera.rotation.x = pitch;
    });

    document.addEventListener('keydown', (e) => {
      keys[e.code] = true;
      if (e.code === 'Digit1') switchWeapon('sword');
      if (e.code === 'Digit2') switchWeapon('gun');
      if (e.code === 'Digit3') switchWeapon('knife');
      if (e.code === 'KeyE') interactWithNPC();
      if (e.code === 'Space' && onGround && isLocked) {
        velocityY = 6.2;
        onGround = false;
      }
    });

    document.addEventListener('keyup', (e) => {
      keys[e.code] = false;
    });

    document.querySelectorAll('.weapon-slot').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        switchWeapon(el.dataset.weapon);
      });
    });
  }

  function checkCollision(nx, nz) {
    if (nx < -42 || nx > 42 || nz < -42 || nz > 42) return true;
    for (const c of colliders) {
      if (nx >= c.minX && nx <= c.maxX && nz >= c.minZ && nz <= c.maxZ) {
        return true;
      }
    }
    return false;
  }

  let prevTime = performance.now();
  function animate() {
    requestAnimationFrame(animate);
    const now = performance.now();
    const dt = Math.min(0.05, (now - prevTime) / 1000);
    prevTime = now;

    if (attackCooldown > 0) attackCooldown -= dt;

    // Di chuyển FPS
    if (isLocked) {
      const speed = keys['ShiftLeft'] || keys['ShiftRight'] ? 9.5 : 6.2;
      const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const move = new THREE.Vector3();

      if (keys['KeyW'] || keys['ArrowUp']) move.add(forward);
      if (keys['KeyS'] || keys['ArrowDown']) move.sub(forward);
      if (keys['KeyD'] || keys['ArrowRight']) move.add(right);
      if (keys['KeyA'] || keys['ArrowLeft']) move.sub(right);

      if (move.lengthSq() > 0) {
        move.normalize().multiplyScalar(speed * dt);
        if (!checkCollision(camera.position.x + move.x, camera.position.z)) {
          camera.position.x += move.x;
        }
        if (!checkCollision(camera.position.x, camera.position.z + move.z)) {
          camera.position.z += move.z;
        }
      }

      // Trọng lực
      velocityY -= 16 * dt;
      camera.position.y += velocityY * dt;
      if (camera.position.y <= PLAYER_HEIGHT) {
        camera.position.y = PLAYER_HEIGHT;
        velocityY = 0;
        onGround = true;
      }
    }

    // Hoạt ảnh NPC Villager nhún nhảy nhẹ & xoay vòng tròn
    if (npcGroup) {
      npcGroup.lookAt(camera.position.x, 0, camera.position.z);
      npcRing.rotation.z += dt * 1.4;
      const distNPC = camera.position.distanceTo(
        new THREE.Vector3(npcGroup.position.x, PLAYER_HEIGHT, npcGroup.position.z)
      );
      qs('npc-prompt').style.display = distNPC < 5.0 && !isQuestionOpen ? 'block' : 'none';
    }

    // Hoạt ảnh vũ khí
    if (attackAnim > 0) {
      attackAnim = Math.max(0, attackAnim - dt * 5.5);
      weaponGroup.rotation.x = -Math.sin(attackAnim * Math.PI) * 0.7;
      weaponGroup.position.z = -0.62 - Math.sin(attackAnim * Math.PI) * 0.18;
    } else {
      weaponGroup.rotation.x = 0;
      weaponGroup.position.z = -0.62;
    }

    // Cập nhật đạn súng
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.mesh.position.addScaledVector(b.dir, 36 * dt);
      b.life -= dt;
      let hit = false;
      for (let j = monsters.length - 1; j >= 0; j--) {
        const m = monsters[j];
        const center = m.mesh.position.clone().add(new THREE.Vector3(0, 1.2, 0));
        if (b.mesh.position.distanceTo(center) < 0.95) {
          damageMonster(j, b.damage, b.dir);
          hit = true;
          break;
        }
      }
      if (hit || b.life <= 0) {
        scene.remove(b.mesh);
        bullets.splice(i, 1);
      }
    }

    // Cập nhật quái vật tiến về phía người chơi
    monsters.forEach((m) => {
      const target = new THREE.Vector3(camera.position.x, 0, camera.position.z);
      const dir = target.sub(m.mesh.position);
      const d = dir.length();
      if (d > 1.8) {
        dir.normalize();
        m.mesh.position.addScaledVector(dir, m.speed * dt);
      }
      m.mesh.lookAt(camera.position.x, 0, camera.position.z);
      m.hpBar.lookAt(camera.position);
    });

    // Cập nhật hạt hiệu ứng
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.y -= 9.8 * dt;
      p.life -= dt;
      if (p.life <= 0) {
        scene.remove(p.mesh);
        particles.splice(i, 1);
      }
    }

    renderer.render(scene, camera);
  }

  document.addEventListener('DOMContentLoaded', initLobby);
})();
