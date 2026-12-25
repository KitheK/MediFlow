from sqlalchemy import Column, Integer, Date, Text, ForeignKey, Boolean
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID
import uuid
from enum import Enum as PyEnum

from .base import Base, TimestampMixin, SoftDeleteMixin, value_enum

class OutcomeType(PyEnum):
    RECOVERED = "recovered"
    IMPROVED = "improved"
    UNCHANGED = "unchanged"
    WORSENED = "worsened"
    DECEASED = "deceased"

class ReadmissionReason(PyEnum):
    INFECTION = "infection"
    COMPLICATION = "complication"
    RELAPSE = "relapse"
    OTHER = "other"

class PatientOutcome(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "patient_outcomes"
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.id"), nullable=False)
    admission_id = Column(UUID(as_uuid=True), ForeignKey("admissions.id"), nullable=True)
    outcome_type = Column(value_enum(OutcomeType), nullable=False)
    outcome_date = Column(Date, nullable=False)
    recovery_time_days = Column(Integer, nullable=True)
    treatment_success = Column(Boolean, nullable=True)
    complications = Column(Text, nullable=True)
    follow_up_required = Column(Boolean, default=False, nullable=False)
    follow_up_date = Column(Date, nullable=True)
    notes = Column(Text, nullable=True)
    
    # Relationships
    patient = relationship("Patient", back_populates="outcomes")
    admission = relationship("Admission")

class Readmission(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "readmissions"
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.id"), nullable=False)
    original_admission_id = Column(UUID(as_uuid=True), ForeignKey("admissions.id"), nullable=False)
    readmission_date = Column(Date, nullable=False)
    days_since_discharge = Column(Integer, nullable=False)
    readmission_reason = Column(value_enum(ReadmissionReason), nullable=False)
    readmission_department_id = Column(UUID(as_uuid=True), ForeignKey("departments.id"), nullable=False)
    severity_score = Column(Integer, nullable=True)  # 1-10
    preventable = Column(Boolean, nullable=True)
    notes = Column(Text, nullable=True)
    
    # Relationships
    patient = relationship("Patient", back_populates="readmissions")
    original_admission = relationship("Admission")
    readmission_department = relationship("Department")

class SatisfactionScore(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "satisfaction_scores"
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.id"), nullable=False)
    admission_id = Column(UUID(as_uuid=True), ForeignKey("admissions.id"), nullable=True)
    survey_date = Column(Date, nullable=False)
    
    # Ratings, all 1-5
    overall_satisfaction = Column(Integer, nullable=False)
    care_quality = Column(Integer, nullable=True)
    communication = Column(Integer, nullable=True)
    cleanliness = Column(Integer, nullable=True)
    food_quality = Column(Integer, nullable=True)
    staff_friendliness = Column(Integer, nullable=True)
    pain_management = Column(Integer, nullable=True)
    discharge_process = Column(Integer, nullable=True)
    
    would_recommend = Column(Boolean, nullable=True)
    comments = Column(Text, nullable=True)
    improvement_suggestions = Column(Text, nullable=True)
    
    # Relationships
    patient = relationship("Patient", back_populates="satisfaction_scores")
    admission = relationship("Admission")
