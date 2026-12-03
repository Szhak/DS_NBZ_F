import os

import pytest
from fastapi.testclient import TestClient

from app.main import api


@pytest.mark.skipif(not os.environ.get('DATABASE_URL'), reason='PostgreSQL is required')
def test_health_checks_database_and_reports_replica(monkeypatch):
    monkeypatch.setenv('INSTANCE', 'health-test')
    with TestClient(api) as client:
        response = client.get('/health')

    assert response.status_code == 200
    assert response.json() == {'status': 'ready', 'replica': 'health-test'}
