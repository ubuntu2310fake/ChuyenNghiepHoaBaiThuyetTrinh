import json
import os
import queue
import threading
import time
import uuid
from flask import Flask, Response, jsonify, redirect, render_template, request, url_for

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.path.join(BASE_DIR, "data.json")
LOCK = threading.Lock()

DEFAULT_SETTINGS = {
    "x": 356,
    "y": 88,
    "font_size": 45,
    "line_height": 1.25,
    "font_weight": 800,
    "letter_spacing": 1,
    "text_color": "#FFFFFF",
    "uppercase": True,
    "shadow_opacity": 0.72,
    "shadow_spread": 56,
    "slide_duration": 520,
    "line_delay": 220,
    "text_align": "left",
    "max_width": 1920,
    "show_line0_offset": False,
}

DEFAULT_DATA = {
    "settings": DEFAULT_SETTINGS.copy(),
    "scripts": [
        {
            "id": "demo-1",
            "title": "CHƯƠNG TRÌNH CHÀO MỪNG\nLỄ KHAI MẠC NĂM 2026",
        },
        {
            "id": "demo-2",
            "title": "TIẾT MỤC MỞ MÀN\nGiai điệu tự hào",
        },
    ],
}

# Trạng thái phát hiện tại trong bộ nhớ
state = {
    "visible": False,
    "text": "",
    "active_id": None,
    "version": 0,
    "updated_at": time.time(),
}

# Danh sách các client SSE đang kết nối
subscribers = []
subscribers_lock = threading.Lock()


def load_data():
    if not os.path.exists(DATA_FILE):
        save_data(DEFAULT_DATA)
        return json.loads(json.dumps(DEFAULT_DATA))
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as f:
            raw = json.load(f)
        settings = DEFAULT_SETTINGS.copy()
        if isinstance(raw.get("settings"), dict):
            settings.update(raw["settings"])
        scripts = raw.get("scripts", [])
        if not isinstance(scripts, list):
            scripts = []
        return {"settings": settings, "scripts": scripts}
    except Exception:
        return json.loads(json.dumps(DEFAULT_DATA))


def save_data(data):
    tmp_file = DATA_FILE + ".tmp"
    with open(tmp_file, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp_file, DATA_FILE)


app_data = load_data()


def get_payload():
    with LOCK:
        return {
            "visible": state["visible"],
            "text": state["text"],
            "active_id": state["active_id"],
            "version": state["version"],
            "updated_at": state["updated_at"],
            "settings": app_data["settings"].copy(),
            "scripts": list(app_data["scripts"]),
        }


def broadcast_event(event_type="state"):
    payload = get_payload()
    msg = f"event: {event_type}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
    with subscribers_lock:
        dead = []
        for q in subscribers:
            try:
                q.put_nowait(msg)
            except queue.Full:
                dead.append(q)
        for q in dead:
            if q in subscribers:
                subscribers.remove(q)


@app.route("/")
def index():
    return redirect(url_for("admin"))


@app.route("/obs")
def obs():
    return render_template("obs.html", initial_state=get_payload())


@app.route("/admin")
def admin():
    return render_template("admin.html", initial_state=get_payload())


@app.route("/api/state", methods=["GET"])
def api_state():
    return jsonify(get_payload())


@app.route("/api/stream")
def api_stream():
    q = queue.Queue(maxsize=30)
    with subscribers_lock:
        subscribers.append(q)

    def event_stream():
        try:
            init_payload = get_payload()
            yield f"event: state\ndata: {json.dumps(init_payload, ensure_ascii=False)}\n\n"
            while True:
                try:
                    msg = q.get(timeout=15)
                    yield msg
                except queue.Empty:
                    yield ": heartbeat\n\n"
        finally:
            with subscribers_lock:
                if q in subscribers:
                    subscribers.remove(q)

    return Response(
        event_stream(),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.route("/api/show", methods=["POST"])
def api_show():
    body = request.get_json(silent=True) or {}
    text = body.get("text", "")
    active_id = body.get("active_id")

    if not isinstance(text, str):
        text = str(text)

    # Giữ nguyên cấu trúc nhiều dòng, loại bỏ dòng trống thừa ở đầu/cuối nếu cần
    lines = [line.strip() for line in text.replace("\r\n", "\n").split("\n")]
    lines = [line for line in lines if line != ""]
    cleaned_text = "\n".join(lines)

    if not cleaned_text:
        return jsonify({"ok": False, "error": "Nội dung tên chương trình đang trống."}), 400

    with LOCK:
        state["visible"] = True
        state["text"] = cleaned_text
        state["active_id"] = active_id
        state["version"] += 1
        state["updated_at"] = time.time()

    broadcast_event("state")
    return jsonify({"ok": True, "state": get_payload()})


@app.route("/api/hide", methods=["POST"])
def api_hide():
    with LOCK:
        state["visible"] = False
        state["active_id"] = None
        state["version"] += 1
        state["updated_at"] = time.time()

    broadcast_event("state")
    return jsonify({"ok": True, "state": get_payload()})


@app.route("/api/scripts", methods=["POST"])
def api_add_script():
    body = request.get_json(silent=True) or {}
    title = body.get("title", "")
    if not isinstance(title, str):
        title = str(title)
    lines = [line.strip() for line in title.replace("\r\n", "\n").split("\n")]
    lines = [line for line in lines if line != ""]
    cleaned = "\n".join(lines)

    if not cleaned:
        return jsonify({"ok": False, "error": "Vui lòng nhập nội dung trước khi thêm vào kịch bản."}), 400

    new_item = {
        "id": uuid.uuid4().hex[:8],
        "title": cleaned,
    }
    with LOCK:
        app_data["scripts"].append(new_item)
        save_data(app_data)

    broadcast_event("scripts")
    return jsonify({"ok": True, "item": new_item, "state": get_payload()})


@app.route("/api/scripts/<script_id>", methods=["PUT"])
def api_update_script(script_id):
    body = request.get_json(silent=True) or {}
    title = body.get("title", "")
    if not isinstance(title, str):
        title = str(title)
    lines = [line.strip() for line in title.replace("\r\n", "\n").split("\n")]
    lines = [line for line in lines if line != ""]
    cleaned = "\n".join(lines)

    if not cleaned:
        return jsonify({"ok": False, "error": "Nội dung kịch bản không được để trống."}), 400

    found = False
    with LOCK:
        for item in app_data["scripts"]:
            if item["id"] == script_id:
                item["title"] = cleaned
                found = True
                break
        if found:
            save_data(app_data)

    if not found:
        return jsonify({"ok": False, "error": "Không tìm thấy mục kịch bản."}), 404

    broadcast_event("scripts")
    return jsonify({"ok": True, "state": get_payload()})


@app.route("/api/scripts/<script_id>", methods=["DELETE"])
def api_delete_script(script_id):
    with LOCK:
        before = len(app_data["scripts"])
        app_data["scripts"] = [s for s in app_data["scripts"] if s["id"] != script_id]
        after = len(app_data["scripts"])
        if before != after:
            save_data(app_data)
            if state["active_id"] == script_id:
                state["visible"] = False
                state["active_id"] = None
                state["version"] += 1
                state["updated_at"] = time.time()

    broadcast_event("state")
    return jsonify({"ok": True, "state": get_payload()})


@app.route("/api/scripts/move", methods=["POST"])
def api_move_script():
    body = request.get_json(silent=True) or {}
    script_id = body.get("id")
    direction = body.get("direction")  # "up" | "down"

    with LOCK:
        scripts = app_data["scripts"]
        idx = next((i for i, s in enumerate(scripts) if s["id"] == script_id), -1)
        if idx != -1:
            if direction == "up" and idx > 0:
                scripts[idx], scripts[idx - 1] = scripts[idx - 1], scripts[idx]
                save_data(app_data)
            elif direction == "down" and idx < len(scripts) - 1:
                scripts[idx], scripts[idx + 1] = scripts[idx + 1], scripts[idx]
                save_data(app_data)

    broadcast_event("scripts")
    return jsonify({"ok": True, "state": get_payload()})


@app.route("/api/settings", methods=["POST"])
def api_settings():
    body = request.get_json(silent=True) or {}
    numeric_int_keys = ["x", "y", "font_size", "font_weight", "letter_spacing", "shadow_spread", "slide_duration", "line_delay", "max_width"]
    numeric_float_keys = ["line_height", "shadow_opacity"]
    bool_keys = ["uppercase", "show_line0_offset"]
    str_keys = ["text_color", "text_align"]

    with LOCK:
        s = app_data["settings"]
        for k in numeric_int_keys:
            if k in body:
                try:
                    s[k] = int(round(float(body[k])))
                except (ValueError, TypeError):
                    pass
        for k in numeric_float_keys:
            if k in body:
                try:
                    s[k] = float(body[k])
                except (ValueError, TypeError):
                    pass
        for k in bool_keys:
            if k in body:
                s[k] = bool(body[k])
        for k in str_keys:
            if k in body and isinstance(body[k], str):
                s[k] = body[k].strip()

        # Giới hạn an toàn
        s["font_size"] = max(16, min(160, s["font_size"]))
        s["line_height"] = max(0.95, min(2.2, s["line_height"]))
        s["shadow_opacity"] = max(0.0, min(1.0, s["shadow_opacity"]))
        s["shadow_spread"] = max(0, min(200, s["shadow_spread"]))
        s["slide_duration"] = max(120, min(2500, s["slide_duration"]))
        s["line_delay"] = max(0, min(1500, s["line_delay"]))
        s["max_width"] = max(200, min(1920, s["max_width"]))
        if s["text_align"] not in ("left", "center", "right"):
            s["text_align"] = "left"

        save_data(app_data)
        state["updated_at"] = time.time()

    broadcast_event("settings")
    return jsonify({"ok": True, "state": get_payload()})


if __name__ == "__main__":
    print("=" * 56)
    print("  HE THONG PHAT TEN CHUONG TRINH OBS (PORT 5012)")
    print("  Admin : http://localhost:5012/admin")
    print("  OBS   : http://localhost:5012/obs")
    print("=" * 56)
    app.run(host="0.0.0.0", port=5012, debug=False, threaded=True)
