import os
import sys
import json
import re
import time
from flask import Flask, render_template, request, jsonify, session
from pptx import Presentation
from dotenv import load_dotenv
from openai import OpenAI

# Load .env from the quiz-generator directory itself
dotenv_path = os.path.join(os.path.dirname(__file__), ".env")
load_dotenv(dotenv_path)

API_KEY = os.getenv("OPENROUTER_API_KEY")
if not API_KEY:
    print("Error: OPENROUTER_API_KEY not found in .env", file=sys.stderr)
    print("Please copy .env.example to .env and add your OpenRouter API key.", file=sys.stderr)
    sys.exit(1)

client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=API_KEY)

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "quiz-generator-secret-key-2024")
app.config["MAX_CONTENT_LENGTH"] = 50 * 1024 * 1024  # 50 MB max upload
app.config["UPLOAD_FOLDER"] = os.path.join(os.path.dirname(__file__), "uploads")

os.makedirs(app.config["UPLOAD_FOLDER"], exist_ok=True)


def extract_text_from_pptx(filepath):
    """Extract all text from a PowerPoint file."""
    prs = Presentation(filepath)
    slides_text = []
    for slide in prs.slides:
        slide_content = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                for paragraph in shape.text_frame.paragraphs:
                    text = paragraph.text.strip()
                    if text:
                        slide_content.append(text)
        slides_text.append("\n".join(slide_content))
    return slides_text


def generate_quiz_questions(slide_text, num_questions, difficulty):
    """Use AI to generate multiple-choice questions from slide text."""
    all_text = "\n\n".join(slide_text)
    
    difficulty_prompt = {
        "Simple": "Generate simple, basic recall questions that test fundamental understanding.",
        "Medium": "Generate moderately challenging questions that test comprehension and application.",
        "Complex": "Generate complex questions that test analysis, synthesis, and deep understanding."
    }
    
    prompt = f"""You are an AI quiz generator. Based on the following presentation content, generate {num_questions} multiple-choice questions.

Difficulty Level: {difficulty}
{difficulty_prompt[difficulty]}

Presentation Content:
{all_text}

IMPORTANT: Return ONLY a valid JSON array. No markdown, no code fences, no extra text.

Each question object must have this exact structure:
{{
    "question": "The question text",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correct_answer": 0,
    "explanation": "Brief explanation of why this answer is correct"
}}

The correct_answer field is the 0-based index of the correct option in the options array.
Generate exactly {num_questions} questions."""

    response = client.chat.completions.create(
        model="openai/gpt-4o-mini",
        messages=[{"role": "user", "content": prompt}],
        max_tokens=2048,
        temperature=0.5,
        timeout=180.0,
    )

    content = response.choices[0].message.content.strip()
    
    # Aggressive cleaning
    # Remove markdown code fences
    content = re.sub(r'^```(?:json)?\s*\n?', '', content)
    content = re.sub(r'\n?\s*```$', '', content)
    # Remove any leading/trailing whitespace or newlines
    content = content.strip()
    
    # Try direct JSON parse first
    try:
        questions = json.loads(content)
        if isinstance(questions, list):
            return questions
    except json.JSONDecodeError:
        pass
    
    # Try to find a JSON array in the response
    match = re.search(r'\[\s*\{.*\}\s*\]', content, re.DOTALL)
    if match:
        try:
            questions = json.loads(match.group())
            if isinstance(questions, list):
                return questions
        except json.JSONDecodeError:
            pass
    
    # Try to fix common JSON issues
    # Replace single quotes with double quotes (for keys)
    fixed = re.sub(r"(?<!\\)'", '"', content)
    try:
        questions = json.loads(fixed)
        if isinstance(questions, list):
            return questions
    except json.JSONDecodeError:
        pass
    
    # Last resort: find any JSON array with regex and try to parse
    matches = list(re.finditer(r'\[.*?\]', content, re.DOTALL))
    for m in matches:
        try:
            questions = json.loads(m.group())
            if isinstance(questions, list) and len(questions) > 0:
                return questions
        except json.JSONDecodeError:
            continue
    
    raise ValueError(f"Failed to parse AI response as JSON. Response was: {content[:500]}")


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/upload", methods=["POST"])
def upload_pptx():
    if "file" not in request.files:
        return jsonify({"error": "No file provided"}), 400
    
    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "No file selected"}), 400
    
    if not file.filename.lower().endswith(".pptx"):
        return jsonify({"error": "Only .pptx files are allowed"}), 400
    
    filepath = os.path.join(app.config["UPLOAD_FOLDER"], file.filename)
    file.save(filepath)
    
    try:
        slides_text = extract_text_from_pptx(filepath)
        slide_count = len(slides_text)
        
        # Create preview (first 200 chars of each slide)
        preview = []
        for i, text in enumerate(slides_text):
            preview_text = text[:200] + "..." if len(text) > 200 else text
            if preview_text.strip():
                preview.append({
                    "slide_number": i + 1,
                    "preview": preview_text,
                    "char_count": len(text)
                })
        
        # Store in session for quiz generation
        session["slide_text"] = slides_text
        session["filename"] = file.filename
        
        return jsonify({
            "success": True,
            "filename": file.filename,
            "slide_count": slide_count,
            "preview": preview
        })
    
    except Exception as e:
        return jsonify({"error": f"Failed to process PPTX: {str(e)}"}), 500


@app.route("/generate_quiz", methods=["POST"])
def generate_quiz():
    data = request.get_json()
    num_questions = data.get("num_questions", 10)
    difficulty = data.get("difficulty", "Medium")
    
    slide_text = session.get("slide_text")
    if not slide_text:
        return jsonify({"error": "No presentation data found. Please upload a file first."}), 400
    
    if num_questions < 5 or num_questions > 30:
        return jsonify({"error": "Number of questions must be between 5 and 30"}), 400
    
    if difficulty not in ["Simple", "Medium", "Complex"]:
        return jsonify({"error": "Invalid difficulty level"}), 400
    
    try:
        questions = generate_quiz_questions(slide_text, num_questions, difficulty)
        session["quiz_questions"] = questions
        return jsonify({
            "success": True,
            "questions": questions,
            "total_questions": len(questions)
        })
    except Exception as e:
        return jsonify({"error": f"Failed to generate quiz: {str(e)}"}), 500


@app.route("/submit_quiz", methods=["POST"])
def submit_quiz():
    data = request.get_json()
    user_answers = data.get("answers", {})
    questions = session.get("quiz_questions", [])
    
    if not questions:
        return jsonify({"error": "No quiz data found. Please generate a quiz first."}), 400
    
    score = 0
    results = []
    
    for i, q in enumerate(questions):
        user_answer = user_answers.get(str(i))
        is_correct = user_answer == q["correct_answer"]
        if is_correct:
            score += 1
        
        results.append({
            "question": q["question"],
            "options": q["options"],
            "correct_answer": q["correct_answer"],
            "user_answer": user_answer,
            "is_correct": is_correct,
            "explanation": q["explanation"]
        })
    
    percentage = round((score / len(questions)) * 100, 1)
    
    return jsonify({
        "success": True,
        "score": score,
        "total": len(questions),
        "percentage": percentage,
        "results": results
    })


if __name__ == "__main__":
    app.run(debug=True, port=5000, use_reloader=False)