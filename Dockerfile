FROM python:3.12-slim AS runtime
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /srv
COPY requirements.txt requirements.lock ./
RUN pip install --no-cache-dir -c requirements.lock -r requirements.txt && useradd --create-home parcel \
    && install -d -o parcel -g parcel /var/lib/parcel
COPY . .
USER parcel
CMD ["uvicorn","app.main:api","--host","0.0.0.0","--port","8000"]

FROM runtime AS tests
USER root
RUN pip install --no-cache-dir -c requirements.lock -r requirements-test.txt
USER parcel
CMD ["pytest","-q","-p","no:cacheprovider","--cov=app","--cov-report=term-missing"]

