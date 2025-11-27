#!/usr/bin/env python3
# backend/fall_detection_inference.py

import sys
import json
import cv2
import mediapipe as mp
from ultralytics import YOLO
import numpy as np
import os

# ---------------------------
#  FIX WINDOWS PATH HERE
# ---------------------------
MODEL_PATH = r"C:\Users\HP\Desktop\AI-GERIATRIC-CARE\FALL-DETECTION\yolov8s.pt"

# Load model safely
model = YOLO(MODEL_PATH)

mp_pose = mp.solutions.pose
pose = mp_pose.Pose(min_detection_confidence=0.5, min_tracking_confidence=0.5)

def calculate_angle(a, b, c):
    """Calculate angle between three points"""
    a = np.array(a)
    b = np.array(b)
    c = np.array(c)
    radians = np.arctan2(c[1]-b[1], c[0]-b[0]) - np.arctan2(a[1]-b[1], a[0]-b[0])
    angle = np.abs(radians * 180.0 / np.pi)
    if angle > 180.0:
        angle = 360 - angle
    return angle

def detect_fall(frame_path):
    """Detect fall from image frame"""
    try:
        frame = cv2.imread(frame_path)
        if frame is None:
            return {"fall_detected": False, "confidence": 0.0, "fall_type": None}

        frame_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)

        # YOLO detection for person
        yolo_results = model(frame)
        person_detected = False

        for info in yolo_results:
            for box in info.boxes:
                class_name = model.names[int(box.cls[0])]
                if class_name == 'person' and float(box.conf[0]) > 0.5:
                    person_detected = True
                    break

        if not person_detected:
            return {"fall_detected": False, "confidence": 0.0, "fall_type": None}

        # MediaPipe Pose detection
        pose_results = pose.process(frame_rgb)

        if not pose_results.pose_landmarks:
            return {"fall_detected": False, "confidence": 0.0, "fall_type": None}

        landmarks = pose_results.pose_landmarks.landmark

        # Key landmarks
        left_shoulder = landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value]
        right_shoulder = landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value]
        left_hip = landmarks[mp_pose.PoseLandmark.LEFT_HIP.value]
        right_hip = landmarks[mp_pose.PoseLandmark.RIGHT_HIP.value]
        left_knee = landmarks[mp_pose.PoseLandmark.LEFT_KNEE.value]
        right_knee = landmarks[mp_pose.PoseLandmark.RIGHT_KNEE.value]
        left_ankle = landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value]
        right_ankle = landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value]

        shoulder_center_y = (left_shoulder.y + right_shoulder.y) / 2
        hip_center_y = (left_hip.y + right_hip.y) / 2

        body_vertical = abs(shoulder_center_y - hip_center_y)

        left_knee_angle = calculate_angle(
            [left_hip.x, left_hip.y],
            [left_knee.x, left_knee.y],
            [left_ankle.x, left_ankle.y]
        )
        right_knee_angle = calculate_angle(
            [right_hip.x, right_hip.y],
            [right_knee.x, right_knee.y],
            [right_ankle.x, right_ankle.y]
        )

        hip_height = 1.0 - hip_center_y

        # FALL LOGIC
        if body_vertical < 0.15 and hip_height < 0.3:
            return {"fall_detected": True, "confidence": 0.95, "fall_type": "horizontal_fall"}

        if hip_height < 0.2:
            return {"fall_detected": True, "confidence": 0.90, "fall_type": "collapsed"}

        if (left_knee_angle < 90 and right_knee_angle < 90) and hip_height < 0.35:
            return {"fall_detected": True, "confidence": 0.75, "fall_type": "crouching_fall"}

        shoulder_tilt = abs(left_shoulder.y - right_shoulder.y)
        if shoulder_tilt > 0.2 and hip_height < 0.4:
            return {"fall_detected": True, "confidence": 0.80, "fall_type": "tilted_fall"}

        return {"fall_detected": False, "confidence": 0.0, "fall_type": None}

    except Exception as e:
        print(f"Error in detection: {str(e)}", file=sys.stderr)
        return {"fall_detected": False, "confidence": 0.0, "fall_type": None}

if __name__ == "__main__":
    if len(sys.argv) < 2:
        result = {"fall_detected": False, "confidence": 0.0, "fall_type": None}
    else:
        frame_path = sys.argv[1]
        result = detect_fall(frame_path)

    print(json.dumps(result))
