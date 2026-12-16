import json
import os
import threading
import time
import uuid
from datetime import datetime
from flask import Flask, jsonify, render_template, request
from flask_sock import Sock

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
QUESTIONS_FILE = os.path.join(DATA_DIR, "questions.json")
HISTORY_FILE = os.path.join(DATA_DIR, "history.json")

os.makedirs(DATA_DIR, exist_ok=True)

app = Flask(__name__)
app.config["SECRET_KEY"] = "minigame3d-winui3-secret"
sock = Sock(app)

state_lock = threading.Lock()
file_lock = threading.Lock()

# Trạng thái các người chơi theo từng luồng WebSocket riêng
players = {}
# Danh sách socket cho Admin & OBS để push realtime
admin_sockets = set()
obs_sockets = set()

# Cấu hình chế độ hiển thị OBS (top1 | top4)
obs_config = {
    "mode": "top1",
    "title": "MINIGAME 3D • BẢNG XẾP HẠNG TRỰC TIẾP"
}


def load_questions():
    with file_lock:
        if not os.path.exists(QUESTIONS_FILE):
            return []
        try:
            with open(QUESTIONS_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return []


def save_questions(data):
    with file_lock:
        with open(QUESTIONS_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)


def load_history():
    with file_lock:
        if not os.path.exists(HISTORY_FILE):
            return []
        try:
            with open(HISTORY_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return []


def append_history(entry):
    with file_lock:
        history = []
        if os.path.exists(HISTORY_FILE):
            try:
                with open(HISTORY_FILE, "r", encoding="utf-8") as f:
                    history = json.load(f)
            except Exception:
                history = []
        history.insert(0, entry)
        history = history[:500]  # Giữ tối đa 500 bản ghi gần nhất cho nhẹ
        with open(HISTORY_FILE, "w", encoding="utf-8") as f:
            json.dump(history, f, ensure_ascii=False, indent=2)


def get_sorted_players():
    with state_lock:
        plist = list(players.values())
    # Sắp xếp theo điểm giảm dần, số nhiệm vụ hoàn thành giảm dần, thời gian cập nhật
    plist.sort(
        key=lambda p: (
            p.get("score", 0),
            p.get("completed_quests", 0),
            p.get("kills", 0),
            -p.get("joined_ts", 0),
        ),
        reverse=True,
    )
    return plist


def broadcast_to_set(socket_set, payload):
    msg = json.dumps(payload, ensure_ascii=False)
    dead = []
    with state_lock:
        targets = list(socket_set)
    for ws in targets:
        try:
            ws.send(msg)
        except Exception:
            dead.append(ws)
    if dead:
        with state_lock:
            for ws in dead:
                socket_set.discard(ws)


def broadcast_snapshot():
    sorted_players = get_sorted_players()
    payload = {
        "type": "snapshot",
        "players": sorted_players,
        "obs_config": obs_config,
        "server_time": datetime.now().strftime("%H:%M:%S"),
    }
    broadcast_to_set(admin_sockets, payload)
    broadcast_to_set(obs_sockets, payload)


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/admin")
def admin_page():
    return render_template("admin.html")


@app.route("/obs")
def obs_page():
    return render_template("obs.html")


@app.route("/api/questions", methods=["GET", "POST"])
def api_questions():
    if request.method == "GET":
        return jsonify({"ok": True, "questions": load_questions()})
    try:
        body = request.get_json(force=True)
        questions = body.get("questions")
        if not isinstance(questions, list):
            return jsonify({"ok": False, "error": "Dữ liệu câu hỏi không hợp lệ"}), 400
        save_questions(questions)
        broadcast_to_set(
            admin_sockets, {"type": "questions_updated", "questions": questions}
        )
        return jsonify({"ok": True, "questions": questions})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500


@app.route("/api/history", methods=["GET", "DELETE"])
def api_history():
    if request.method == "GET":
        return jsonify({"ok": True, "history": load_history()})
    with file_lock:
        with open(HISTORY_FILE, "w", encoding="utf-8") as f:
            json.dump([], f, ensure_ascii=False, indent=2)
    broadcast_to_set(admin_sockets, {"type": "history_cleared"})
    return jsonify({"ok": True})


@app.route("/api/obs_config", methods=["GET", "POST"])
def api_obs_config():
    if request.method == "GET":
        return jsonify({"ok": True, "obs_config": obs_config})
    try:
        body = request.get_json(force=True)
        mode = body.get("mode")
        if mode in ("top1", "top4"):
            obs_config["mode"] = mode
        if "title" in body and isinstance(body["title"], str):
            obs_config["title"] = body["title"][:80]
        broadcast_snapshot()
        return jsonify({"ok": True, "obs_config": obs_config})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@sock.route("/ws/player")
def ws_player(ws):
    """Mỗi máy / mỗi người chơi chạy trên một luồng WebSocket riêng biệt."""
    player_id = str(uuid.uuid4())[:8]
    client_ip = request.remote_addr or "127.0.0.1"
    thread_name = threading.current_thread().name

    try:
        while True:
            raw = ws.receive()
            if raw is None:
                break
            try:
                data = json.loads(raw)
            except Exception:
                continue

            msg_type = data.get("type")

            if msg_type == "join":
                name = str(data.get("name", "Người chơi")).strip()[:24] or "Người chơi"
                character = data.get("character", "steve")
                if character not in ("steve", "alex"):
                    character = "steve"
                machine_id = str(data.get("machine_id", player_id))[:16]

                with state_lock:
                    players[player_id] = {
                        "id": player_id,
                        "machine_id": machine_id,
                        "ip": client_ip,
                        "ws_thread": thread_name,
                        "name": name,
                        "character": character,
                        "score": 0,
                        "kills": 0,
                        "current_quest": 1,
                        "completed_quests": 0,
                        "total_quests": len(load_questions()) or 5,
                        "quest_progress": 0,
                        "quest_target": 2,
                        "weapon": "sword",
                        "hp": 100,
                        "pos": {"x": 0, "y": 1.7, "z": 18},
                        "status": "Đang chơi",
                        "online": True,
                        "joined_ts": time.time(),
                        "last_seen": datetime.now().strftime("%H:%M:%S"),
                    }

                append_history(
                    {
                        "time": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                        "player_id": player_id,
                        "player_name": name,
                        "character": character,
                        "event": "JOIN",
                        "detail": f"Tham gia phòng từ {client_ip} (Luồng {thread_name})",
                        "score": 0,
                    }
                )

                ws.send(
                    json.dumps(
                        {
                            "type": "welcome",
                            "player_id": player_id,
                            "ws_thread": thread_name,
                            "questions": load_questions(),
                        },
                        ensure_ascii=False,
                    )
                )
                broadcast_snapshot()

            elif msg_type == "state_update":
                with state_lock:
                    if player_id in players:
                        p = players[player_id]
                        for field in (
                            "score",
                            "kills",
                            "current_quest",
                            "completed_quests",
                            "quest_progress",
                            "quest_target",
                            "weapon",
                            "hp",
                            "pos",
                            "yaw",
                            "pitch",
                            "status",
                        ):
                            if field in data:
                                p[field] = data[field]
                        p["last_seen"] = datetime.now().strftime("%H:%M:%S")
                broadcast_snapshot()

            elif msg_type == "answer_question":
                quest_id = data.get("quest_id")
                chosen = str(data.get("chosen", "")).upper()
                questions = load_questions()
                q_obj = next((q for q in questions if q.get("id") == quest_id), None)

                is_correct = False
                points_earned = 0
                correct_ans = "A"
                if q_obj:
                    correct_ans = str(q_obj.get("correct", "A")).upper()
                    is_correct = chosen == correct_ans
                    points_earned = int(q_obj.get("points", 100)) if is_correct else 20

                player_name = "Người chơi"
                char_name = "steve"
                new_score = 0

                with state_lock:
                    if player_id in players:
                        p = players[player_id]
                        p["score"] = p.get("score", 0) + points_earned
                        p["completed_quests"] = max(
                            p.get("completed_quests", 0), int(quest_id or 0)
                        )
                        if p["completed_quests"] >= len(questions):
                            p["status"] = "Hoàn thành 5/5"
                        else:
                            p["current_quest"] = p["completed_quests"] + 1
                        p["last_seen"] = datetime.now().strftime("%H:%M:%S")
                        player_name = p["name"]
                        char_name = p["character"]
                        new_score = p["score"]

                append_history(
                    {
                        "time": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                        "player_id": player_id,
                        "player_name": player_name,
                        "character": char_name,
                        "event": "ANSWER",
                        "detail": f"Câu {quest_id}: chọn {chosen} ({'Đúng' if is_correct else 'Sai, đáp án ' + correct_ans}) +{points_earned}đ",
                        "score": new_score,
                    }
                )

                ws.send(
                    json.dumps(
                        {
                            "type": "answer_result",
                            "quest_id": quest_id,
                            "is_correct": is_correct,
                            "correct": correct_ans,
                            "points_earned": points_earned,
                            "total_score": new_score,
                        },
                        ensure_ascii=False,
                    )
                )
                broadcast_snapshot()

            elif msg_type == "ping":
                ws.send(json.dumps({"type": "pong"}))

    except Exception:
        pass
    finally:
        with state_lock:
            if player_id in players:
                players[player_id]["online"] = False
                players[player_id]["status"] = "Đã thoát"
                players[player_id]["last_seen"] = datetime.now().strftime("%H:%M:%S")
        broadcast_snapshot()


@sock.route("/ws/admin")
def ws_admin(ws):
    with state_lock:
        admin_sockets.add(ws)
    try:
        ws.send(
            json.dumps(
                {
                    "type": "snapshot",
                    "players": get_sorted_players(),
                    "obs_config": obs_config,
                    "questions": load_questions(),
                    "history": load_history(),
                    "server_time": datetime.now().strftime("%H:%M:%S"),
                },
                ensure_ascii=False,
            )
        )
        while True:
            raw = ws.receive()
            if raw is None:
                break
            try:
                data = json.loads(raw)
            except Exception:
                continue

            action = data.get("action")
            if action == "set_obs_mode":
                mode = data.get("mode")
                if mode in ("top1", "top4"):
                    obs_config["mode"] = mode
                    broadcast_snapshot()
            elif action == "remove_player":
                pid = data.get("player_id")
                with state_lock:
                    players.pop(pid, None)
                broadcast_snapshot()
            elif action == "reset_all_players":
                with state_lock:
                    players.clear()
                broadcast_snapshot()
    except Exception:
        pass
    finally:
        with state_lock:
            admin_sockets.discard(ws)


@sock.route("/ws/obs")
def ws_obs(ws):
    with state_lock:
        obs_sockets.add(ws)
    try:
        ws.send(
            json.dumps(
                {
                    "type": "snapshot",
                    "players": get_sorted_players(),
                    "obs_config": obs_config,
                    "server_time": datetime.now().strftime("%H:%M:%S"),
                },
                ensure_ascii=False,
            )
        )
        while True:
            raw = ws.receive()
            if raw is None:
                break
            try:
                data = json.loads(raw)
                if data.get("action") == "set_obs_mode":
                    mode = data.get("mode")
                    if mode in ("top1", "top4"):
                        obs_config["mode"] = mode
                        broadcast_snapshot()
            except Exception:
                continue
    except Exception:
        pass
    finally:
        with state_lock:
            obs_sockets.discard(ws)


if __name__ == "__main__":
    print("Server Minigame 3D đang chạy tại http://0.0.0.0:5000")
    app.run(host="0.0.0.0", port=5000, debug=False, threaded=True)
