"""add customer name to credit predictions

Revision ID: 1f43a8c9d2e7
Revises: 8a62c91f44be
Create Date: 2026-12-17
"""
from alembic import op
import sqlalchemy as sa

revision = "1f43a8c9d2e7"
down_revision = "8a62c91f44be"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("credit_prediction") as batch_op:
        batch_op.add_column(sa.Column("customer_name", sa.String(length=160), nullable=True))


def downgrade():
    with op.batch_alter_table("credit_prediction") as batch_op:
        batch_op.drop_column("customer_name")