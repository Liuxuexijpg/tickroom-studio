-- The web process receives only this application's restricted role.
\getenv app_password TICKROOM_DB_PASSWORD
CREATE ROLE tickroom LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE tickroom TO tickroom;
GRANT USAGE, CREATE ON SCHEMA public TO tickroom;
