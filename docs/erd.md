# VetSlot entity relationship diagram

```mermaid
erDiagram
    USER ||--o| CLIENT_PROFILES : owns
    USER o|--o{ CLIENT_PROFILES : creates_or_records_consent_for
    CLIENT_PROFILES ||--o{ PETS : owns
    CLIENT_PROFILES ||--o{ APPOINTMENTS : books

    DOCTORS ||--o{ DOCTOR_SPECIALIZATIONS : has
    SPECIALIZATIONS ||--o{ DOCTOR_SPECIALIZATIONS : assigned_to
    SPECIALIZATIONS o|--o{ VISIT_TYPES : required_by
    DOCTORS ||--o{ WORKING_HOURS : works
    DOCTORS ||--o{ DOCTOR_TIME_OFF : takes
    ROOMS ||--o{ ROOM_BLOCKS : blocked_by

    PETS ||--o{ APPOINTMENTS : attends
    VISIT_TYPES ||--o{ APPOINTMENTS : categorizes
    DOCTORS ||--o{ APPOINTMENTS : sees
    ROOMS ||--o{ APPOINTMENTS : hosts
    USER ||--o{ APPOINTMENTS : creates_or_cancels

    APPOINTMENTS ||--o{ APPOINTMENT_EVENTS : records
    USER ||--o{ APPOINTMENT_EVENTS : acts
    PETS ||--o{ VACCINATIONS : receives
    APPOINTMENTS o|--o{ VACCINATIONS : may_record
    USER ||--o{ VACCINATIONS : records

    APPOINTMENTS o|--o{ REMINDERS : triggers
    VACCINATIONS o|--o{ REMINDERS : triggers
    USER o|--o{ AUDIT_LOG : acts_in

    USER {
        string id PK
        string email UK
        user_role role
    }
    CLIENT_PROFILES {
        string id PK
        string user_id FK,UK
        string created_by_staff_id FK
        string consent_recorded_by_id FK
    }
    PETS {
        string id PK
        string client_id FK
        pet_species species
        timestamptz deleted_at
    }
    CLINIC_SETTINGS {
        string id PK
        string name
        string timezone
    }
    SPECIALIZATIONS {
        string id PK
        string code UK
    }
    DOCTORS {
        string id PK
        string display_name
        boolean active
    }
    DOCTOR_SPECIALIZATIONS {
        string doctor_id PK,FK
        string specialization_id PK,FK
    }
    ROOMS {
        string id PK
        string name
        room_type type
    }
    VISIT_TYPES {
        string id PK
        string code UK
        string required_specialization_id FK
    }
    WORKING_HOURS {
        string id PK
        string doctor_id FK
        int weekday
    }
    DOCTOR_TIME_OFF {
        string id PK
        string doctor_id FK
        timestamptz starts_at
        timestamptz ends_at
    }
    ROOM_BLOCKS {
        string id PK
        string room_id FK
        timestamptz starts_at
        timestamptz ends_at
    }
    APPOINTMENTS {
        string id PK
        string client_id FK
        string pet_id FK
        string visit_type_id FK
        string doctor_id FK
        string room_id FK
        timestamptz starts_at
        appointment_status status
    }
    APPOINTMENT_EVENTS {
        string id PK
        string appointment_id FK
        string actor_id FK
        appointment_event_type type
    }
    VACCINATIONS {
        string id PK
        string pet_id FK
        string appointment_id FK
        string created_by FK
    }
    REMINDERS {
        string id PK
        string appointment_id FK
        string vaccination_id FK
        reminder_status status
        timestamptz send_at
    }
    AUDIT_LOG {
        string id PK
        string actor_id FK
        string entity
        string entity_id
    }
    RATE_LIMITS {
        string key PK
        int count
        timestamptz window_start
    }
```

The database migration adds PostgreSQL exclusion constraints preventing overlapping confirmed or completed appointments for a doctor, room, or pet. Appointment ranges are half-open, so adjacent appointments are allowed. A reminder must target exactly one appointment or vaccination, and audit-log rows are append-only.
