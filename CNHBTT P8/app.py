import json
import os
import threading
import time
import uuid
from pathlib import Path

from flask import Flask, send_from_directory
from flask_sock import Sock

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
QUESTIONS_PATH = BASE_DIR / "questions.json"

ADMIN_PIN = "123456"
PORT = int(os.environ.get("PORT", 3000))

ROLE_ASSETS = {
    "Lốp trưởng": "/assets/loptruong.jpg",
    "Lốp phó": "/assets/loppho.jpg",
    "Người yêu": "/assets/ngyeu.jpg",
}

MEANINGFUL_MESSAGES = [
    "Đừng để trái tim mình mãi là chiếc lốp dự phòng nằm trong cốp xe của ai đó.",
    "Yêu hết mình là điều tuyệt vời, nhưng hãy dành sự chân thành cho người coi bạn là ưu tiên số một.",
    "Trong tình yêu, bạn xứng đáng là tay lái chính chứ không phải phương án thay thế khi trời mưa.",
    "Tỉnh táo nhận ra giá trị bản thân là bước đầu tiên để tìm thấy một tình yêu đích thực.",
    "Lốp trưởng kiên cường hay Lốp phó âm thầm — ai rồi cũng xứng đáng được gọi tên là Người yêu chính thức!",
]

with open(QUESTIONS_PATH, "r", encoding="utf-8") as f:
    questions = json.load(f)

app = Flask(__name__, static_folder=str(PUBLIC_DIR), static_url_path="")
sock = Sock(app)

state_lock = threading.Lock()

# Mỗi kết nối WebSocket có một wsId duy nhất (luồng riêng biệt, không trùng ai)
clients = {}  # ws_id -> {"ws": ws, "wsId": ws_id, "channel": str, "playerId": str|None, "isAdmin": bool}

# Dữ liệu người chơi độc lập theo playerId
players = {}

game_state = {
    "status": "CLOSED",  # CLOSED | OPEN | REVEAL | FINISHED
    "currentIndex": 0,
    "revealedAnswers": {},  # questionId -> correctIndex
}


def get_current_question():
    idx = game_state["currentIndex"]
    if 0 <= idx < len(questions):
        return questions[idx]
    return None


def get_leaderboard():
    q = get_current_question()
    q_id = q["id"] if q else None
    result = []
    for p in players.values():
        result.append(
            {
                "playerId": p["playerId"],
                "wsId": p["wsId"],
                "name": p["name"],
                "role": p["role"],
                "avatar": p["avatar"],
                "score": p["score"],
                "online": p["online"],
                "answeredCurrent": bool(q_id is not None and q_id in p["answers"]),
            }
        )
    result.sort(key=lambda item: (-item["score"], item["name"].lower()))
    return result


def get_option_stats(question_id):
    counts = [0, 0, 0, 0]
    for p in players.values():
        ans = p["answers"].get(question_id)
        if ans is not None:
            idx = ans["optionIndex"]
            if 0 <= idx < 4:
                counts[idx] += 1
    return counts


def send_safe(ws, data):
    try:
        ws.send(json.dumps(data, ensure_ascii=False))
        return True
    except Exception:
        return False


def build_player_payload(player, ws_id):
    q = get_current_question()
    is_revealed = game_state["status"] in ("REVEAL", "FINISHED")
    revealed_correct = game_state["revealedAnswers"].get(q["id"]) if q else None
    leaderboard = get_leaderboard()

    rank_idx = -1
    if player:
        for i, item in enumerate(leaderboard):
            if item["playerId"] == player["playerId"]:
                rank_idx = i
                break

    q_payload = None
    if q:
        q_payload = {
            "id": q["id"],
            "question": q["question"],
            "options": q["options"],
            "correctIndex": revealed_correct if (is_revealed and revealed_correct is not None) else None,
            "explanation": q["explanation"] if is_revealed else None,
        }

    p_payload = None
    if player:
        my_ans = player["answers"].get(q["id"])["optionIndex"] if (q and q["id"] in player["answers"]) else None
        p_payload = {
            "playerId": player["playerId"],
            "name": player["name"],
            "role": player["role"],
            "avatar": player["avatar"],
            "score": player["score"],
            "rank": rank_idx + 1 if rank_idx >= 0 else None,
            "myAnswer": my_ans,
            "lastResult": player["lastResult"],
        }

    return {
        "type": "player_state",
        "wsId": ws_id,
        "gameStatus": game_state["status"],
        "totalQuestions": len(questions),
        "currentIndex": game_state["currentIndex"],
        "question": q_payload,
        "player": p_payload,
        "playerCount": len(players),
    }


def build_obs_payload():
    q = get_current_question()
    is_revealed = game_state["status"] in ("REVEAL", "FINISHED")
    revealed_correct = game_state["revealedAnswers"].get(q["id"]) if q else None
    leaderboard = get_leaderboard()
    answered_count = (
        sum(1 for p in players.values() if q["id"] in p["answers"]) if q else 0
    )

    q_payload = None
    if q:
        q_payload = {
            "id": q["id"],
            "question": q["question"],
            "options": q["options"],
            "correctIndex": revealed_correct if (is_revealed and revealed_correct is not None) else None,
            "explanation": q["explanation"] if is_revealed else None,
            "stats": get_option_stats(q["id"]),
        }

    return {
        "type": "obs_state",
        "gameStatus": game_state["status"],
        "totalQuestions": len(questions),
        "currentIndex": game_state["currentIndex"],
        "question": q_payload,
        "leaderboard": leaderboard,
        "totalPlayers": len(players),
        "answeredCount": answered_count,
        "meaningfulMessage": MEANINGFUL_MESSAGES[game_state["currentIndex"] % len(MEANINGFUL_MESSAGES)],
    }


def build_admin_payload():
    q = get_current_question()
    return {
        "type": "admin_state",
        "gameStatus": game_state["status"],
        "totalQuestions": len(questions),
        "currentIndex": game_state["currentIndex"],
        "questions": [
            {
                "index": idx,
                "id": item["id"],
                "question": item["question"],
                "options": item["options"],
                "correctIndex": item["correctIndex"],
                "explanation": item["explanation"],
                "confirmed": item["id"] in game_state["revealedAnswers"],
            }
            for idx, item in enumerate(questions)
        ],
        "currentStats": get_option_stats(q["id"]) if q else [0, 0, 0, 0],
        "revealedCorrect": game_state["revealedAnswers"].get(q["id"]) if q else None,
        "leaderboard": get_leaderboard(),
    }


def broadcast_all():
    for ws_id, client in list(clients.items()):
        ch = client["channel"]
        if ch == "player":
            player = players.get(client["playerId"]) if client["playerId"] else None
            send_safe(client["ws"], build_player_payload(player, ws_id))
        elif ch == "obs":
            send_safe(client["ws"], build_obs_payload())
        elif ch == "admin" and client["isAdmin"]:
            send_safe(client["ws"], build_admin_payload())


def confirm_current_answer():
    q = get_current_question()
    if not q:
        return
    correct_index = q["correctIndex"]
    game_state["revealedAnswers"][q["id"]] = correct_index
    game_state["status"] = "REVEAL"

    correct_responders = []
    for player in players.values():
        if q["id"] in player["scoredQuestions"]:
            continue
        ans = player["answers"].get(q["id"])
        if ans is not None and ans["optionIndex"] == correct_index:
            correct_responders.append((player, ans["answeredAt"]))
        else:
            player["scoredQuestions"].add(q["id"])
            player["lastResult"] = {
                "questionId": q["id"],
                "isCorrect": False,
                "pointsEarned": 0,
            }

    correct_responders.sort(key=lambda pair: pair[1])
    for idx, (player, _) in enumerate(correct_responders):
        speed_bonus = max(0, 20 - idx * 2)
        points_earned = 100 + speed_bonus
        player["score"] += points_earned
        player["scoredQuestions"].add(q["id"])
        player["lastResult"] = {
            "questionId": q["id"],
            "isCorrect": True,
            "pointsEarned": points_earned,
        }


@app.route("/")
def serve_player():
    return send_from_directory(PUBLIC_DIR, "index.html")


@app.route("/admin")
def serve_admin():
    return send_from_directory(PUBLIC_DIR, "admin.html")


@app.route("/obs")
def serve_obs():
    return send_from_directory(PUBLIC_DIR, "obs.html")


@sock.route("/ws")
def handle_ws(ws):
    ws_id = str(uuid.uuid4())
    client_info = {
        "ws": ws,
        "wsId": ws_id,
        "channel": "unknown",
        "playerId": None,
        "isAdmin": False,
    }
    with state_lock:
        clients[ws_id] = client_info

    send_safe(ws, {"type": "connected", "wsId": ws_id})

    try:
        while True:
            raw = ws.receive()
            if raw is None:
                break
            try:
                msg = json.loads(raw)
            except Exception:
                continue

            msg_type = msg.get("type")

            with state_lock:
                if msg_type == "register_channel":
                    ch = msg.get("channel")
                    if ch == "obs":
                        client_info["channel"] = "obs"
                        send_safe(ws, build_obs_payload())
                    elif ch == "player":
                        client_info["channel"] = "player"
                        pid = msg.get("playerId")
                        if pid and pid in players:
                            existing = players[pid]
                            existing["wsId"] = ws_id
                            existing["online"] = True
                            client_info["playerId"] = pid
                        player = players.get(client_info["playerId"]) if client_info["playerId"] else None
                        send_safe(ws, build_player_payload(player, ws_id))
                    elif ch == "admin":
                        client_info["channel"] = "admin"
                        send_safe(ws, {"type": "admin_auth_required", "wsId": ws_id})
                    continue

                if msg_type == "player_join":
                    client_info["channel"] = "player"
                    name = str(msg.get("name") or "").strip()[:40]
                    role = msg.get("role") if msg.get("role") in ROLE_ASSETS else "Lốp trưởng"
                    if not name:
                        send_safe(ws, {"type": "error", "message": "Vui lòng nhập tên của lốp trưởng!"})
                        continue

                    pid = client_info["playerId"]
                    player = players.get(pid) if pid else None
                    if not player:
                        pid = str(uuid.uuid4())
                        player = {
                            "playerId": pid,
                            "wsId": ws_id,
                            "name": name,
                            "role": role,
                            "avatar": ROLE_ASSETS[role],
                            "score": 0,
                            "answers": {},
                            "scoredQuestions": set(),
                            "lastResult": None,
                            "online": True,
                        }
                        players[pid] = player
                        client_info["playerId"] = pid
                    else:
                        player["name"] = name
                        player["role"] = role
                        player["avatar"] = ROLE_ASSETS[role]
                        player["wsId"] = ws_id
                        player["online"] = True

                    broadcast_all()
                    continue

                if msg_type == "player_answer":
                    if game_state["status"] != "OPEN":
                        continue
                    player = players.get(client_info["playerId"]) if client_info["playerId"] else None
                    q = get_current_question()
                    if not player or not q:
                        continue
                    try:
                        opt_idx = int(msg.get("optionIndex"))
                    except (TypeError, ValueError):
                        continue
                    if not (0 <= opt_idx < 4):
                        continue

                    player["answers"][q["id"]] = {
                        "optionIndex": opt_idx,
                        "answeredAt": int(time.time() * 1000),
                    }
                    send_safe(ws, build_player_payload(player, ws_id))
                    for c in list(clients.values()):
                        if c["channel"] == "obs":
                            send_safe(c["ws"], build_obs_payload())
                        elif c["channel"] == "admin" and c["isAdmin"]:
                            send_safe(c["ws"], build_admin_payload())
                    continue

                if msg_type == "admin_auth":
                    client_info["channel"] = "admin"
                    if str(msg.get("pin")) == ADMIN_PIN:
                        client_info["isAdmin"] = True
                        send_safe(ws, {"type": "admin_auth_ok", "wsId": ws_id})
                        send_safe(ws, build_admin_payload())
                    else:
                        client_info["isAdmin"] = False
                        send_safe(ws, {"type": "admin_auth_fail", "message": "Mã PIN không đúng!"})
                    continue

                if client_info["channel"] == "admin" and client_info["isAdmin"]:
                    if msg_type == "admin_open_game":
                        if game_state["status"] == "FINISHED":
                            game_state["currentIndex"] = 0
                        game_state["status"] = "OPEN"
                        broadcast_all()
                    elif msg_type == "admin_close_game":
                        game_state["status"] = "CLOSED"
                        broadcast_all()
                    elif msg_type == "admin_select_question":
                        try:
                            idx = int(msg.get("index"))
                        except (TypeError, ValueError):
                            idx = -1
                        if 0 <= idx < len(questions):
                            game_state["currentIndex"] = idx
                            q = get_current_question()
                            game_state["status"] = (
                                "REVEAL" if (q and q["id"] in game_state["revealedAnswers"]) else "OPEN"
                            )
                            broadcast_all()
                    elif msg_type == "admin_next_question":
                        if game_state["currentIndex"] < len(questions) - 1:
                            game_state["currentIndex"] += 1
                            q = get_current_question()
                            game_state["status"] = (
                                "REVEAL" if (q and q["id"] in game_state["revealedAnswers"]) else "OPEN"
                            )
                        else:
                            game_state["status"] = "FINISHED"
                        broadcast_all()
                    elif msg_type == "admin_prev_question":
                        if game_state["currentIndex"] > 0:
                            game_state["currentIndex"] -= 1
                            q = get_current_question()
                            game_state["status"] = (
                                "REVEAL" if (q and q["id"] in game_state["revealedAnswers"]) else "OPEN"
                            )
                        broadcast_all()
                    elif msg_type == "admin_confirm_answer":
                        confirm_current_answer()
                        broadcast_all()
                    elif msg_type == "admin_finish_game":
                        game_state["status"] = "FINISHED"
                        broadcast_all()
                    elif msg_type == "admin_reset_game":
                        game_state["status"] = "CLOSED"
                        game_state["currentIndex"] = 0
                        game_state["revealedAnswers"] = {}
                        for p in players.values():
                            p["score"] = 0
                            p["answers"] = {}
                            p["scoredQuestions"] = set()
                            p["lastResult"] = None
                        broadcast_all()
                    elif msg_type == "admin_kick_player":
                        kick_pid = msg.get("playerId")
                        if kick_pid and kick_pid in players:
                            del players[kick_pid]
                            for c in list(clients.values()):
                                if c["playerId"] == kick_pid:
                                    c["playerId"] = None
                                    send_safe(
                                        c["ws"],
                                        {
                                            "type": "kicked",
                                            "message": "Bạn đã được quản trị viên mời khỏi phòng.",
                                        },
                                    )
                            broadcast_all()
    finally:
        with state_lock:
            pid = client_info["playerId"]
            if pid and pid in players and players[pid]["wsId"] == ws_id:
                players[pid]["online"] = False
            clients.pop(ws_id, None)
            broadcast_all()


if __name__ == "__main__":
    print("==============================================")
    print("  AI LA LOP TRUONG (Python Flask) dang chay!")
    print(f"  Nguoi choi (DT): http://localhost:{PORT}/")
    print(f"  Admin (PC):      http://localhost:{PORT}/admin")
    print(f"  OBS / TV:        http://localhost:{PORT}/obs")
    print("==============================================")
    app.run(host="0.0.0.0", port=PORT, threaded=True)
