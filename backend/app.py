import argparse
import threading
from io import BytesIO
from pathlib import Path

import mediapipe as mp
import numpy as np
from flask import Flask, jsonify, request
from PIL import Image, ImageOps, UnidentifiedImageError


MODEL = Path(__file__).parent / "models" / "gesture_recognizer.task"
MAX_FRAME_SIDE = 1024
MAX_UPLOAD_PIXELS = 12_000_000


def read_image():
    if request.mimetype == "application/octet-stream":
        width = request.args.get("width", type=int)
        height = request.args.get("height", type=int)
        if not (width and height and 0 < width <= MAX_FRAME_SIDE
                and 0 < height <= MAX_FRAME_SIDE):
            raise ValueError("摄像头画面尺寸不受支持")
        payload = request.get_data()
        if len(payload) != width * height * 4:
            raise ValueError("摄像头画面数据不完整")
        return Image.frombytes("RGBA", (width, height), payload).convert("RGB")

    photo = request.files.get("photo")
    if not photo:
        raise ValueError("请选择手势照片")
    with Image.open(BytesIO(photo.read()), formats=("JPEG", "PNG", "WEBP")) as image:
        if image.width * image.height > MAX_UPLOAD_PIXELS:
            raise ValueError("照片分辨率过高，请缩小后重试")
        image = ImageOps.exif_transpose(image).convert("RGB")
        image.thumbnail((800, 800))
        return image


def create_app():
    if not MODEL.is_file():
        raise FileNotFoundError("缺少手势模型，请先运行 backend/setup.ps1")
    vision = mp.tasks.vision
    recognizer = vision.GestureRecognizer.create_from_options(
        vision.GestureRecognizerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL)),
            running_mode=vision.RunningMode.IMAGE,
            num_hands=1,
        )
    )
    lock = threading.Lock()
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024

    @app.get("/api/health")
    def health():
        return jsonify(ready=True)

    @app.errorhandler(413)
    def oversized(_error):
        return jsonify(message="图片数据超出 5 MB，请使用较小的照片"), 413

    @app.post("/api/gesture")
    def gesture():
        try:
            image = read_image()
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
            return jsonify(message="图片无法读取，请选择 JPG、PNG 或 WebP"), 400
        except ValueError as error:
            return jsonify(message=str(error)), 400

        frame = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(image))
        with lock:
            result = recognizer.recognize(frame)
        top = result.gestures[0][0] if result.gestures and result.gestures[0] else None
        return jsonify(
            hand=bool(result.hand_landmarks),
            label=top.category_name if top else None,
            score=round(top.score, 4) if top else 0,
        )
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8765, type=int)
    args = parser.parse_args()
    create_app().run(host=args.host, port=args.port, debug=False)
