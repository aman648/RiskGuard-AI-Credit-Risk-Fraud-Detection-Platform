"""add user-scoped prediction runs and saved row results

Revision ID: 8a62c91f44be
Revises: b4dd8ac455d0
Create Date: 2026-12-16
"""
from alembic import op
import sqlalchemy as sa

revision = "8a62c91f44be"
down_revision = "b4dd8ac455d0"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "prediction_run",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("user.id"), nullable=False),
        sa.Column("model_type", sa.String(length=20), nullable=False),
        sa.Column("file_name", sa.String(length=255), nullable=False),
        sa.Column("total_rows", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("successful_rows", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("failed_rows", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_prediction_run_user_id", "prediction_run", ["user_id"])
    op.create_index("ix_prediction_run_model_type", "prediction_run", ["model_type"])

    op.create_table(
        "prediction_run_item",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("run_id", sa.Integer(), sa.ForeignKey("prediction_run.id", ondelete="CASCADE"), nullable=False),
        sa.Column("row_number", sa.Integer(), nullable=False),
        sa.Column("features", sa.JSON(), nullable=False),
        sa.Column("probability", sa.Float(), nullable=True),
        sa.Column("risk_level", sa.String(length=20), nullable=True),
        sa.Column("decision", sa.String(length=30), nullable=True),
        sa.Column("error", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_prediction_run_item_run_id", "prediction_run_item", ["run_id"])

    with op.batch_alter_table("fraud_prediction") as batch_op:
        batch_op.add_column(sa.Column("user_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("run_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("features", sa.JSON(), nullable=True))
        batch_op.create_foreign_key("fk_fraud_prediction_user", "user", ["user_id"], ["id"])
        batch_op.create_foreign_key("fk_fraud_prediction_run", "prediction_run", ["run_id"], ["id"])
        batch_op.create_index("ix_fraud_prediction_user_id", ["user_id"])
        batch_op.create_index("ix_fraud_prediction_run_id", ["run_id"])

    with op.batch_alter_table("credit_prediction") as batch_op:
        batch_op.add_column(sa.Column("user_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("run_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("features", sa.JSON(), nullable=True))
        batch_op.create_foreign_key("fk_credit_prediction_user", "user", ["user_id"], ["id"])
        batch_op.create_foreign_key("fk_credit_prediction_run", "prediction_run", ["run_id"], ["id"])
        batch_op.create_index("ix_credit_prediction_user_id", ["user_id"])
        batch_op.create_index("ix_credit_prediction_run_id", ["run_id"])


def downgrade():
    with op.batch_alter_table("credit_prediction") as batch_op:
        batch_op.drop_index("ix_credit_prediction_run_id")
        batch_op.drop_index("ix_credit_prediction_user_id")
        batch_op.drop_constraint("fk_credit_prediction_run", type_="foreignkey")
        batch_op.drop_constraint("fk_credit_prediction_user", type_="foreignkey")
        batch_op.drop_column("features")
        batch_op.drop_column("run_id")
        batch_op.drop_column("user_id")

    with op.batch_alter_table("fraud_prediction") as batch_op:
        batch_op.drop_index("ix_fraud_prediction_run_id")
        batch_op.drop_index("ix_fraud_prediction_user_id")
        batch_op.drop_constraint("fk_fraud_prediction_run", type_="foreignkey")
        batch_op.drop_constraint("fk_fraud_prediction_user", type_="foreignkey")
        batch_op.drop_column("features")
        batch_op.drop_column("run_id")
        batch_op.drop_column("user_id")

    op.drop_index("ix_prediction_run_item_run_id", table_name="prediction_run_item")
    op.drop_table("prediction_run_item")
    op.drop_index("ix_prediction_run_model_type", table_name="prediction_run")
    op.drop_index("ix_prediction_run_user_id", table_name="prediction_run")
    op.drop_table("prediction_run")
