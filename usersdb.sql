/*
 * IN ORDER TO GET THE DATABASE YOU HAVE TO ADD IT MANUALLY IN PGADMIN
 */
drop table if exists users;

create table if not exists users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100),
    email VARCHAR(100),
    age INTEGER
);
