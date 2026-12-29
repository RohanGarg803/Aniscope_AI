FROM python:3.13-slim
WORKDIR /app
COPY requirements-web.txt .
RUN pip install --no-cache-dir -r requirements-web.txt
COPY . .
ENV PORT=7860
EXPOSE 7860
CMD ["python", "run_web.py"]
