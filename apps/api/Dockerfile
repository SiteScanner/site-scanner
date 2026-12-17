FROM python:3.12-slim

WORKDIR /app

RUN adduser --disabled-password --gecos "" sentinel

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt asyncpg

COPY app ./app
COPY engine ./engine

RUN chown -R sentinel:sentinel /app
USER sentinel

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
