import os

from alembic import context
from sqlalchemy import create_engine

url = os.environ["DATABASE_URL"].replace("postgresql://", "postgresql+psycopg://", 1)
with create_engine(url).begin() as connection:
    connection.exec_driver_sql("SELECT pg_advisory_xact_lock(238281)")
    context.configure(connection=connection)
    with context.begin_transaction():
        context.run_migrations()
