-- Runs once, when the local Postgres volume is first initialised.
-- A separate role and database for the destructive test suites: the test role
-- owns klopino_test and cannot connect to the development database at all, so
-- a misconfigured test run fails to connect instead of truncating dev data.
CREATE ROLE klopino_test LOGIN PASSWORD 'klopino_test';
CREATE DATABASE klopino_test OWNER klopino_test;
REVOKE CONNECT ON DATABASE klopino FROM PUBLIC;
