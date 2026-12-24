FROM python:3.12-alpine

WORKDIR /app
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt || true
COPY sync_server ./sync_server
COPY web ./web
COPY pwa ./pwa

ENV SYNC_HOST=0.0.0.0 \
    SYNC_PORT=8750 \
    SYNC_SERVER_DATA_DIR=/data \
    SYNC_TRUST_PROXY=1

RUN mkdir -p /data && adduser -D -H -s /sbin/nologin syncuser && chown -R syncuser:syncuser /data /app
USER syncuser

EXPOSE 8750
VOLUME ["/data"]
CMD ["python3", "-m", "sync_server.app"]
