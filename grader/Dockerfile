FROM python:3.11-slim

WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py live.py exam.pdf ./grader/
COPY skills/ ./grader/skills/
RUN useradd --create-home proctor && install -d -o proctor -g proctor /app/grader/data
USER proctor
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn grader.app:app --host 0.0.0.0 --port \"${PORT:-8000}\""]
