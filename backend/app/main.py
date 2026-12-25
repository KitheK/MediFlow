from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer
from contextlib import asynccontextmanager
import uvicorn

from app.database import engine, get_db
from app.api import auth, patients, analytics, resources
from app.core.config import settings
from app.core.startup_checks import secret_key_problem
from app.upgrade_database import needs_upgrade

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    problem = secret_key_problem(settings)
    if problem:
        raise RuntimeError(problem)
    if needs_upgrade(engine):
        raise RuntimeError(
            "The database needs upgrading. Stop the server and run: python -m app.upgrade_database"
        )
    yield
    # Shutdown
    pass

app = FastAPI(
    title="Mediflow Healthcare Analytics Platform",
    description="A comprehensive healthcare analytics platform for tracking patient outcomes and optimizing resource allocation",
    version="1.0.0",
    lifespan=lifespan
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Security
security = HTTPBearer()

# Include routers
app.include_router(auth.router, prefix="/api/auth", tags=["Authentication"])
app.include_router(patients.router, prefix="/api/patients", tags=["Patients"])
app.include_router(analytics.router, prefix="/api/analytics", tags=["Analytics"])
app.include_router(resources.router, prefix="/api/resources", tags=["Resources"])

@app.get("/")
async def root():
    return {
        "message": "Welcome to Mediflow Healthcare Analytics Platform",
        "version": "1.0.0",
        "docs": "/docs"
    }

@app.get("/health")
async def health_check():
    return {"status": "healthy", "service": "mediflow-backend"}

if __name__ == "__main__":
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8000,
        reload=True
    )

