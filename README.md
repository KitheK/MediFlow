# Mediflow Medical Platform

A comprehensive, production-ready medical workflow management system with a modern React frontend and FastAPI backend. Built for healthcare professionals to manage patients, resources, appointments, and analytics with enterprise-grade security and performance.

## 🚀 Quick Start

### Prerequisites
- Python 3.13+
- Node.js 18 or higher

The database is a SQLite file that is created for you. See [Installation & Running](#installation--running).

## 🛠️ Technology Stack

### Backend (FastAPI/Python)
- **FastAPI** - Modern Python web framework with automatic API docs
- **SQLAlchemy** - Database ORM with relationship management
- **SQLite/PostgreSQL** - Database storage with migration support
- **JWT Authentication** - Secure token-based authentication
- **bcrypt** - Password hashing and security
- **Pydantic** - Data validation and serialization
- **uvicorn** - ASGI server for production deployment
- **Docker** - Containerization and deployment

### Frontend (React.js)
- **React 18+** - Modern UI framework with hooks
- **React Query (@tanstack/react-query)** - Server state management
- **Recharts** - Advanced data visualization and analytics
- **Tailwind CSS** - Utility-first styling
- **Axios** - HTTP client for API communication
- **React Router** - Client-side routing
- **Jest & Testing Library** - Comprehensive testing suite
- **Webpack** - Module bundling and optimization

### Database & Security
- **SQLAlchemy Models** - Relational data modeling
- **JWT Tokens** - Secure API authentication
- **Password Hashing** - bcrypt security implementation
- **CORS Support** - Cross-origin resource sharing
- **Input Validation** - Pydantic schema validation

## 📊 Core Features

### Patient Management System
- **Comprehensive Patient Profiles** - Demographics, medical history, insurance
- **Medical Records** - EHR-compliant record keeping with audit trails
- **Patient Search & Filtering** - Advanced search capabilities
- **Document Management** - Upload and manage patient documents
- **Insurance Verification** - Real-time coverage checking

### Resource Management
- **Medical Equipment Tracking** - Availability, maintenance, allocation
- **Staff Scheduling** - Doctor availability and appointment management
- **Inventory Management** - Medical supplies and medication tracking
- **Room Management** - Facility scheduling and utilization

### Analytics & Reporting
- **Real-time Dashboard** - Live metrics and KPIs
- **Patient Analytics** - Demographics, visit patterns, outcomes
- **Resource Utilization** - Equipment usage, staff efficiency
- **Financial Reports** - Revenue tracking, billing analytics
- **Custom Reports** - Exportable data analysis

### Authentication & Security
- **JWT-based Authentication** - Secure token management
- **Role-based Access Control** - Fine-grained permissions
- **Password Security** - bcrypt hashing with salt
- **Session Management** - Secure user sessions
- **API Rate Limiting** - Protection against abuse
  
### Installation & Running

The commands below are for Windows. On macOS or Linux, write `venv/bin/python` instead of `venv\Scripts\python`.

**1. Set up the server** (once):
```bash
cd backend
python -m venv venv
venv\Scripts\python -m pip install -r requirements-dev.txt
```

**2. Create your admin account** (once). It asks for a username, email, name and password:
```bash
venv\Scripts\python -m app.create_admin
```

**3. Start the server** and leave it running:
```bash
venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

**4. Start the web app** in a second terminal:
```bash
cd frontend
npm install
npm start
```

Sign in at the address it prints, normally `http://localhost:3000`. If another program is using port 3000,
answer `Y` when asked to use a different one; nothing else needs to change.

**After getting new code**, stop the server and bring the database up to date before starting it again:
```bash
cd backend
venv\Scripts\python -m pip install -r requirements-dev.txt
venv\Scripts\python -m app.upgrade_database
```
It keeps your accounts and records, and saves a copy of the old database beside it first
(`mediflow.before-<version>.db`). That copy is only made for SQLite: back up PostgreSQL yourself first, with `pg_dump`.
Running it again when nothing is new changes nothing. The server won't start
until this is done, and says so.

- API documentation: `http://localhost:8000/docs`
- Appointments and Doctors show sample data only. The server has no endpoints for them yet.
- Docker is not working yet: `backend/docker-compose.yml` points at folders and a frontend Dockerfile that don't exist.

## 📁 Complete Project Structure

```
mediflow/
├── backend/                       # FastAPI Backend
│   ├── app/                       # Main application package
│   │   ├── api/                   # API route handlers
│   │   │   ├── analytics.py       # Analytics endpoints
│   │   │   ├── auth.py           # Authentication endpoints
│   │   │   ├── patients.py       # Patient management endpoints
│   │   │   ├── resources.py      # Resource management endpoints
│   │   │   └── __init__.py
│   │   ├── core/                 # Core configuration and security
│   │   │   ├── config.py         # Application configuration
│   │   │   ├── security.py       # Security utilities (JWT, password hashing)
│   │   │   └── __init__.py
│   │   ├── models/               # SQLAlchemy database models
│   │   │   ├── base.py           # Base model class
│   │   │   ├── patient.py        # Patient model
│   │   │   ├── outcome.py        # Medical outcome model
│   │   │   ├── resource.py       # Resource model
│   │   │   ├── analytics.py      # Analytics data model
│   │   │   ├── user.py           # User accounts and roles
│   │   │   └── __init__.py
│   │   ├── schemas/              # Pydantic schemas for validation
│   │   │   ├── patient.py        # Patient schemas
│   │   │   ├── outcome.py        # Outcome schemas
│   │   │   ├── resource.py       # Resource schemas
│   │   │   ├── user.py           # User schemas
│   │   │   ├── analytics.py      # Analytics schemas
│   │   │   └── __init__.py
│   │   ├── database.py           # Database configuration and connection
│   │   ├── main.py               # FastAPI application entry point
│   │   ├── create_admin.py       # Creates the first admin account
│   │   ├── upgrade_database.py   # Creates the database or brings it up to date
│   │   ├── migrations/           # One file for each change to the database
│   │   └── __init__.py
│   ├── venv/                     # Python virtual environment
│   ├── docker-compose.yml        # Docker Compose configuration
│   ├── Dockerfile               # Docker image definition
│   ├── init.sql                 # Database initialization script
│   ├── mediflow.db              # SQLite database file (created with your admin account)
│   ├── tests/                   # Server tests
│   ├── requirements.txt         # Python dependencies
│   └── requirements-dev.txt     # The same, plus test tools
├── frontend/                     # React Frontend
│   ├── public/                   # Static public assets
│   ├── src/                     # React application source code
│   ├── build/                   # Production build output
│   │   └── static/
│   │       ├── css/            # Compiled CSS stylesheets
│   │       └── js/             # Bundled JavaScript files
│   ├── node_modules/            # Project dependencies (auto-generated)
│   └── package.json            # Project configuration and dependencies
└── README.md                    # Project documentation
```



## 🔧 API Endpoints

### Authentication
- `POST /api/auth/login` - User login with JWT token
- `POST /api/auth/register` - New user registration
- `POST /api/auth/refresh` - Refresh access token
- `POST /api/auth/logout` - Secure logout

### Patient Management
- `GET /api/patients` - List all patients with pagination
- `POST /api/patients` - Create new patient record
- `GET /api/patients/{id}` - Get detailed patient information
- `PUT /api/patients/{id}` - Update patient details
- `DELETE /api/patients/{id}` - Archive patient record
- `GET /api/patients/{id}/history` - Patient medical history

### Resource Management
- `GET /api/resources` - List medical resources
- `POST /api/resources` - Add new resource
- `PUT /api/resources/{id}` - Update resource availability
- `GET /api/resources/availability` - Check resource availability
- `POST /api/resources/{id}/allocate` - Allocate resource

### Analytics & Reporting
- `GET /api/analytics/overview` - System overview statistics
- `GET /api/analytics/patient-stats` - Patient demographic analytics
- `GET /api/analytics/resource-usage` - Resource utilization metrics
- `GET /api/analytics/financial` - Revenue and billing reports

## 🚀 Deployment

### Docker Deployment (Production)
```bash
# Build and start all services
docker-compose -f docker-compose.prod.yml up --build -d

# View logs
docker-compose logs -f

# Scale backend services
docker-compose up --scale backend=3
```

### Manual Production Deployment

**Backend:**
```bash
# Install dependencies
pip install -r requirements.txt

# Set production environment
export ENVIRONMENT=production
export DATABASE_URL=postgresql://user:pass@localhost/mediflow
export SECRET_KEY=<your own key, see Configuration>

# Create or upgrade the database
python -m app.upgrade_database

# Start with gunicorn
gunicorn app.main:app -w 4 -k uvicorn.workers.UvicornWorker
```

**Frontend:**
```bash
# Build for production
npm run build

# Serve with nginx or static server
serve -s build -l 3000
```

## 🧪 Testing & Development

### Backend Testing
```bash
cd backend
venv\Scripts\python -m pytest
```

### Frontend Testing
```bash
cd frontend
npm test
```

### Checks on Pull Requests
Each part of the project belongs to a lane, and each lane has its own checks. A pull request runs the checks of
every lane it touches, all at once, plus shared tests when lanes meet. [The lanes folder](lanes/) holds them.
Cursor then reviews the change: see [Setting up the Cursor review](docs/github-setup.md).

### Development Scripts
```bash
# Build the web app for production (also runs the type checker and linter)
cd frontend
npm run build
```

## ⚙️ Configuration

### Environment Variables
All optional for local use. Put them in `backend/.env`:
```env
ENVIRONMENT=local
DATABASE_URL=sqlite:///./mediflow.db
SECRET_KEY=<paste your own key here>
ACCESS_TOKEN_EXPIRE_MINUTES=30
```
`SECRET_KEY` signs the login tokens, and the built-in default is public in this repository. Before anyone else can
reach the server, set `ENVIRONMENT=production` and make your own key:
```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```
The server won't start with an example key, or one shorter than 32 characters, if `ENVIRONMENT` isn't `local`, the database isn't SQLite, or
`ALLOWED_ORIGINS` lists an address other than this computer. It can't tell when you share a purely local setup
some other way, such as `--host 0.0.0.0`, so set the key yourself first.

If the web app and server are hosted at different addresses, build the web app with `REACT_APP_API_URL` set to
the server's address, and add the web app's address to `ALLOWED_ORIGINS`.

### Frontend Configuration
The React app automatically connects to the backend API and includes:
- Responsive design for all screen sizes
- Progressive Web App (PWA) capabilities
- Optimized bundle splitting
- Service worker for offline functionality

## 📈 Performance & Monitoring

### Backend Performance
- **Async/Await**: FastAPI's asynchronous request handling
- **Database Connection Pooling**: Efficient database connections
- **Caching**: Redis integration for frequent queries
- **Background Tasks**: Celery for heavy operations

### Frontend Performance
- **Code Splitting**: Automatic bundle optimization
- **Lazy Loading**: Component-level code splitting
- **Memoization**: React.memo and useMemo optimizations
- **Service Worker**: Caching and offline functionality

## 🔒 Security Features

### Data Protection
- **HIPAA Compliance** - Healthcare data protection standards
- **Encryption at Rest** - Database encryption for sensitive data
- **SSL/TLS** - Secure data transmission
- **Input Sanitization** - Protection against injection attacks

### Access Control
- **JWT Authentication** - Stateless token-based auth
- **Role-based Permissions** - Granular access control
- **Session Management** - Secure user sessions
- **Audit Logging** - Complete activity tracking

## 📋 Future Roadmap

### High Priority
- [ ] **PostgreSQL Migration** - Production database upgrade
- [ ] **Enhanced API Documentation** - Comprehensive Swagger docs
- [ ] **Unit Test Coverage** - 90%+ test coverage
- [ ] **Real-time Updates** - WebSocket integration
- [ ] **Advanced Analytics** - Machine learning insights

### Medium Priority
- [ ] **Mobile App** - React Native companion app
- [ ] **Microservices Architecture** - Service decomposition
- [ ] **Advanced Search** - Elasticsearch integration
- [ ] **Backup & Recovery** - Automated backup system
- [ ] **Multi-tenant Support** - Multiple facility management

### Security & Compliance
- [ ] **Two-factor Authentication** - Enhanced security
- [ ] **Data Encryption** - End-to-end encryption
- [ ] **Compliance Auditing** - HIPAA audit trails
- [ ] **Penetration Testing** - Regular security assessments

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/new-feature`
3. Make your changes with proper tests
4. Run tests: `npm test` (frontend) and `pytest` (backend)
5. Commit changes: `git commit -am 'Add new feature'`
6. Push to branch: `git push origin feature/new-feature`
7. Submit a pull request

### Development Guidelines
- Follow PEP 8 for Python code
- Use ESLint and Prettier for JavaScript
- Write tests for new features
- Update documentation for API changes
- Use conventional commit messages

## 📝 License

This project is licensed under the MIT License - see the LICENSE file for details.

## 🆘 Support & Troubleshooting

### Common Issues
- **Docker Build Failures**: Check Docker version and available memory
- **API Connection Issues**: Verify backend is running on port 8000
- **Database Errors**: Check database initialization and permissions
- **Frontend Build Issues**: Clear node_modules and reinstall

---

**Built with ❤️ for healthcare professionals**

*Simple, clean, and easy to run - perfect for medical practice management!*
