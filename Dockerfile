FROM python:3.12-slim
WORKDIR /app
COPY feeds.py sevennews.py newspaper_research.py sources.json edition.json ./
COPY web ./web
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 SEVENNEWS_HOST=0.0.0.0 SEVENNEWS_DATA=/data
RUN mkdir /data && chown 10001:10001 /data
USER 10001:10001
EXPOSE 8080
CMD ["python", "sevennews.py"]
