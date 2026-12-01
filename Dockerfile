FROM python:3.12-slim
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends texlive-xetex texlive-fonts-recommended \
    && rm -rf /var/lib/apt/lists/*
COPY feeds.py sevennews.py newspaper_content.py newspaper_research.py newspaper_pdf.py newspaper.tex ./
COPY sources.json edition.json editorial.json books.json ./
COPY web ./web
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 SEVENNEWS_HOST=0.0.0.0 SEVENNEWS_DATA=/data
RUN mkdir /data && chown 10001:10001 /data
USER 10001:10001
EXPOSE 8080
CMD ["python", "sevennews.py"]
