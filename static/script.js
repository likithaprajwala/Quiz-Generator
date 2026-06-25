// ============================================================
// QuizForge AI - Frontend Application Logic
// ============================================================

document.addEventListener('DOMContentLoaded', function() {
    // State
    let questions = [];
    let currentQuestionIndex = 0;
    let userAnswers = {};
    let isSubmitted = false;

    // DOM Elements - Upload
    const fileInput = document.getElementById('fileInput');
    const browseBtn = document.getElementById('browseBtn');
    const uploadArea = document.getElementById('uploadArea');
    const fileInfo = document.getElementById('fileInfo');
    const fileName = document.getElementById('fileName');
    const fileStatus = document.getElementById('fileStatus');
    const processBtn = document.getElementById('processBtn');
    const uploadError = document.getElementById('uploadError');

    // DOM Elements - Preview
    const gotoConfigBtn = document.getElementById('gotoConfigBtn');

    // DOM Elements - Config
    const numQuestionsInput = document.getElementById('numQuestionsInput');
    const difficultySelect = document.getElementById('difficultySelect');
    const generateBtn = document.getElementById('generateBtn');
    const generateError = document.getElementById('generateError');

    // DOM Elements - Quiz
    const questionContainer = document.getElementById('questionContainer');
    const currentQSpan = document.getElementById('currentQuestion');
    const totalQSpan = document.getElementById('totalQuestions');
    const progressBar = document.getElementById('progressBar');
    const prevBtn = document.getElementById('prevBtn');
    const nextBtn = document.getElementById('nextBtn');
    const submitBtn = document.getElementById('submitBtn');

    // DOM Elements - Results
    const resultsSummary = document.getElementById('resultsSummary');
    const resultsDetail = document.getElementById('resultsDetail');
    const retakeBtn = document.getElementById('retakeBtn');
    const newFileBtn = document.getElementById('newFileBtn');

    // Step sections
    const stepUpload = document.getElementById('step-upload');
    const stepPreview = document.getElementById('step-preview');
    const stepConfig = document.getElementById('step-config');
    const stepLoading = document.getElementById('step-loading');
    const stepQuiz = document.getElementById('step-quiz');
    const stepResults = document.getElementById('step-results');

    let selectedFile = null;

    // ============================================================
    // File Upload Handling
    // ============================================================

    browseBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        fileInput.click();
    });

    uploadArea.addEventListener('click', function() {
        fileInput.click();
    });

    fileInput.addEventListener('change', function() {
        if (this.files && this.files[0]) {
            handleFileSelect(this.files[0]);
        }
    });

    uploadArea.addEventListener('dragover', function(e) {
        e.preventDefault();
        this.classList.add('dragover');
    });

    uploadArea.addEventListener('dragleave', function(e) {
        e.preventDefault();
        this.classList.remove('dragover');
    });

    uploadArea.addEventListener('drop', function(e) {
        e.preventDefault();
        this.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleFileSelect(e.dataTransfer.files[0]);
        }
    });

    function handleFileSelect(file) {
        if (!file.name.toLowerCase().endsWith('.pptx')) {
            showError(uploadError, 'Only .pptx files are allowed.');
            return;
        }
        selectedFile = file;
        document.querySelector('.upload-content').style.display = 'none';
        fileInfo.style.display = 'flex';
        fileName.textContent = file.name;
        fileStatus.textContent = 'Ready to process';
        hideError(uploadError);
    }

    processBtn.addEventListener('click', function() {
        if (!selectedFile) return;
        processBtn.disabled = true;
        fileStatus.textContent = 'Uploading and processing...';
        hideError(uploadError);

        const formData = new FormData();
        formData.append('file', selectedFile);

        fetch('/upload', {
            method: 'POST',
            body: formData
        })
        .then(response => response.json())
        .then(data => {
            processBtn.disabled = false;
            if (data.error) {
                showError(uploadError, data.error);
                fileStatus.textContent = 'Error processing file';
                return;
            }
            displayPreview(data);
            showStep(stepPreview);
            fileStatus.textContent = 'Processed successfully ✅';
        })
        .catch(err => {
            processBtn.disabled = false;
            showError(uploadError, 'Network error. Please try again.');
            fileStatus.textContent = 'Error processing file';
        });
    });

    // ============================================================
    // Preview Display
    // ============================================================

    function displayPreview(data) {
        document.getElementById('slideCount').textContent = data.slide_count;
        let totalChars = 0;
        data.preview.forEach(s => totalChars += s.char_count);
        document.getElementById('charCount').textContent = totalChars.toLocaleString();

        const slideList = document.getElementById('slideList');
        slideList.innerHTML = '';
        data.preview.forEach(slide => {
            const div = document.createElement('div');
            div.className = 'slide-item';
            div.innerHTML = `
                <div class="slide-header">
                    <span class="slide-number">Slide ${slide.slide_number}</span>
                    <span class="slide-chars">${slide.char_count} chars</span>
                </div>
                <div class="slide-preview">${escapeHtml(slide.preview)}</div>
            `;
            slideList.appendChild(div);
        });
    }

    // "Generate Questions" button after preview
    gotoConfigBtn.addEventListener('click', function() {
        showStep(stepConfig);
    });

    // ============================================================
    // Quiz Configuration
    // ============================================================

    // Validate number input
    numQuestionsInput.addEventListener('change', function() {
        let val = parseInt(this.value);
        if (isNaN(val) || val < 5) this.value = 5;
        if (val > 30) this.value = 30;
    });

    generateBtn.addEventListener('click', function() {
        const numQuestions = parseInt(numQuestionsInput.value);
        const difficulty = difficultySelect.value;

        if (isNaN(numQuestions) || numQuestions < 5 || numQuestions > 30) {
            showError(generateError, 'Number of questions must be between 5 and 30.');
            return;
        }

        showStep(stepLoading);
        hideError(generateError);

        fetch('/generate_quiz', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ num_questions: numQuestions, difficulty: difficulty })
        })
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                showError(generateError, data.error);
                showStep(stepConfig);
                return;
            }

            questions = data.questions;
            userAnswers = {};
            currentQuestionIndex = 0;
            isSubmitted = false;

            totalQSpan.textContent = questions.length;
            renderQuestion(0);
            updateProgressBar();
            showStep(stepQuiz);
            updateQuizNav();
        })
        .catch(err => {
            showError(generateError, 'Network error. Please try again.');
            showStep(stepConfig);
        });
    });

    // ============================================================
    // Quiz - Render Question with Radio Buttons
    // ============================================================

    function renderQuestion(index) {
        const q = questions[index];
        if (!q) return;

        const letters = ['A', 'B', 'C', 'D'];
        const selectedAnswer = userAnswers[index];

        let optionsHtml = '';
        q.options.forEach((option, i) => {
            let optionClass = 'option-item';
            if (selectedAnswer === i) {
                optionClass += ' selected';
            }
            if (isSubmitted) {
                if (i === q.correct_answer) {
                    optionClass += ' correct';
                } else if (selectedAnswer === i && i !== q.correct_answer) {
                    optionClass += ' incorrect';
                }
            }
            optionsHtml += `
                <div class="${optionClass}" data-option-index="${i}">
                    <span class="option-radio"></span>
                    <span class="option-text">${escapeHtml(option)}</span>
                    ${isSubmitted && i === q.correct_answer ? '<span class="option-icon">✅</span>' : ''}
                    ${isSubmitted && selectedAnswer === i && i !== q.correct_answer ? '<span class="option-icon">❌</span>' : ''}
                </div>
            `;
        });

        let explanationHtml = '';
        if (isSubmitted) {
            explanationHtml = `
                <div class="result-explanation" style="margin-top: 20px;">
                    <strong>📖 Explanation:</strong> ${escapeHtml(q.explanation)}
                </div>
            `;
        }

        questionContainer.innerHTML = `
            <div class="question-text">${escapeHtml(q.question)}</div>
            <div class="options-list">${optionsHtml}</div>
            ${explanationHtml}
        `;

        currentQSpan.textContent = index + 1;

        // Add click handlers to options (only if not submitted)
        if (!isSubmitted) {
            document.querySelectorAll('.option-item').forEach(el => {
                el.addEventListener('click', function() {
                    const optionIndex = parseInt(this.dataset.optionIndex);
                    selectOption(index, optionIndex);
                });
            });
        }
    }

    function selectOption(questionIndex, optionIndex) {
        userAnswers[questionIndex] = optionIndex;
        renderQuestion(currentQuestionIndex);
        updateProgressBar();
    }

    function updateProgressBar() {
        if (!questions.length) return;
        let answered = 0;
        for (let i = 0; i < questions.length; i++) {
            if (userAnswers[i] !== undefined) answered++;
        }
        const pct = (answered / questions.length) * 100;
        progressBar.style.width = pct + '%';
    }

    function updateQuizNav() {
        prevBtn.disabled = currentQuestionIndex === 0;
        const isLast = currentQuestionIndex === questions.length - 1;

        if (isSubmitted) {
            submitBtn.style.display = 'none';
            nextBtn.style.display = 'none';
            prevBtn.disabled = false;
        } else if (isLast) {
            submitBtn.style.display = 'inline-flex';
            nextBtn.style.display = 'none';
        } else {
            submitBtn.style.display = 'none';
            nextBtn.style.display = 'inline-flex';
        }
    }

    // Previous button
    prevBtn.addEventListener('click', function() {
        if (currentQuestionIndex > 0) {
            currentQuestionIndex--;
            renderQuestion(currentQuestionIndex);
            updateQuizNav();
        }
    });

    // Next button
    nextBtn.addEventListener('click', function() {
        if (currentQuestionIndex < questions.length - 1) {
            currentQuestionIndex++;
            renderQuestion(currentQuestionIndex);
            updateQuizNav();
        }
    });

    // Submit quiz
    submitBtn.addEventListener('click', function() {
        const unanswered = [];
        for (let i = 0; i < questions.length; i++) {
            if (userAnswers[i] === undefined) {
                unanswered.push(i + 1);
            }
        }

        if (unanswered.length > 0) {
            if (!confirm(`You have ${unanswered.length} unanswered question(s): ${unanswered.join(', ')}. Submit anyway?`)) {
                return;
            }
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Submitting...';

        fetch('/submit_quiz', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ answers: userAnswers })
        })
        .then(response => response.json())
        .then(data => {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Quiz';
            if (data.error) {
                showError(generateError, data.error);
                return;
            }
            isSubmitted = true;
            displayResults(data);
            showStep(stepResults);
        })
        .catch(err => {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Quiz';
            showError(generateError, 'Network error. Please try again.');
        });
    });

    // ============================================================
    // Results Display
    // ============================================================

    function displayResults(data) {
        const percentage = data.percentage;
        let scoreClass = 'passing';
        let message = '';
        let messageClass = '';

        if (percentage === 100) {
            message = '🎉 Perfect Score! Excellent work!';
            messageClass = 'result-perfect';
        } else if (percentage >= 80) {
            message = '🌟 Great job! You have a strong understanding!';
            messageClass = 'result-good';
        } else if (percentage >= 50) {
            message = '📚 Good effort! Review the explanations to improve.';
            messageClass = 'result-average';
        } else {
            message = '💪 Keep studying! Review the material and try again.';
            messageClass = 'result-poor';
            scoreClass = 'failing';
        }

        resultsSummary.innerHTML = `
            <div class="result-score ${scoreClass}">${data.score}/${data.total}</div>
            <div class="result-label">${percentage}% Correct</div>
            <div class="result-message ${messageClass}">${message}</div>
        `;

        const letters = ['A', 'B', 'C', 'D'];
        let detailHtml = '';

        data.results.forEach((r, i) => {
            const resultClass = r.is_correct ? 'correct' : 'incorrect';
            const statusIcon = r.is_correct ? '✅' : '❌';

            let answersHtml = '';
            r.options.forEach((option, j) => {
                let answerClass = '';
                if (j === r.correct_answer) {
                    answerClass = 'correct-answer';
                } else if (r.user_answer === j && !r.is_correct) {
                    answerClass = 'user-incorrect';
                }
                if (r.user_answer === j && r.is_correct) {
                    answerClass = 'user-correct';
                }
                const indicator = j === r.correct_answer ? ' ✓' : (r.user_answer === j && !r.is_correct ? ' ✗' : '');
                answersHtml += `<div class="result-answer ${answerClass}">${letters[j]}. ${escapeHtml(option)}${indicator}</div>`;
            });

            detailHtml += `
                <div class="result-item ${resultClass}">
                    <div class="result-q-text">${statusIcon} Q${i + 1}: ${escapeHtml(r.question)}</div>
                    <div class="result-answers">${answersHtml}</div>
                    <div class="result-explanation">
                        <strong>📖 Explanation:</strong> ${escapeHtml(r.explanation)}
                    </div>
                </div>
            `;
        });

        resultsDetail.innerHTML = detailHtml;
    }

    // ============================================================
    // Utility Functions
    // ============================================================

    function showStep(stepElement) {
        document.querySelectorAll('.step-section').forEach(s => s.classList.remove('active'));
        stepElement.classList.add('active');
    }

    function showError(element, message) {
        element.textContent = message;
        element.style.display = 'block';
    }

    function hideError(element) {
        element.style.display = 'none';
        element.textContent = '';
    }

    function escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Retake Test - go back to config with same data
    retakeBtn.addEventListener('click', function() {
        userAnswers = {};
        currentQuestionIndex = 0;
        isSubmitted = false;
        progressBar.style.width = '0%';
        showStep(stepConfig);
        hideError(generateError);
    });

    // Upload New PPT - full reset
    newFileBtn.addEventListener('click', function() {
        location.reload();
    });
});