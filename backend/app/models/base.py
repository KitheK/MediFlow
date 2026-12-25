from sqlalchemy import Column, Integer, DateTime, Enum, func
from sqlalchemy.ext.declarative import declarative_base
from datetime import datetime

Base = declarative_base()

def value_enum(enum_class):
    """Column type that stores an enum's value ("occupied"), not its name ("OCCUPIED").

    The API, init.sql and the report queries all use the lowercase values.
    """
    return Enum(enum_class, values_callable=lambda members: [m.value for m in members])

class TimestampMixin:
    """Mixin to add created_at and updated_at timestamps to models"""
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

class SoftDeleteMixin:
    """Mixin to add soft delete functionality to models"""
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    is_deleted = Column(Integer, default=0, nullable=False)  # 0 = active, 1 = deleted

