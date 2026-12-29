from sqlalchemy import Column, Integer, DateTime, Enum, func
from sqlalchemy.ext.declarative import declarative_base
from datetime import datetime

Base = declarative_base()

def value_enum(enum_class):
    return Enum(enum_class, values_callable=lambda members: [m.value for m in members])

class TimestampMixin:
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

class SoftDeleteMixin:
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    is_deleted = Column(Integer, default=0, nullable=False)
