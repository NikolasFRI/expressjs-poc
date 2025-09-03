import { Server } from 'http';
import express, { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import winston from 'winston';
import { TransportStreamOptions } from 'winston-transport';
import LokiTransport from "winston-loki"
import { register, collectDefaultMetrics } from 'prom-client';
import { faker } from '@faker-js/faker';
var format = require('pg-format');

const logger = winston.createLogger({
  transports: [new LokiTransport({
      host: "http://localhost:3100",
      json: true,
      format: winston.format.json(),
      replaceTimestamp: true,
      onConnectionError: (err) => console.error(err)
    }),
    new winston.transports.Console({
      format: winston.format.combine(winston.format.simple(), winston.format.colorize())
    })]
})

const pool = new Pool({
  user: 'postgres',
  host: 'localhost',
  database: 'usersDB',
  password: 'postgres',
  port: 5432
});

const app = express();

app.use((req: Request, res: Response, next: NextFunction) => {
  logger.info(`${req.method} ${req.url}`);
  next();
});

app.get('/metrics', (req,res) => {
  res.setHeader('Content-Type',register.contentType)
  register.metrics().then(data => res.send(data));
})

app.use(express.json());

app.get('/users', async (req: Request, res: Response) => {
  try {
    const { rows } = await pool.query('SELECT * FROM users');
    res.status(200).json(rows);
  } catch (error) {
    logger.error('Error executing query', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/users', async (req: Request, res: Response) => {
  const { id, name, email, age } = req.body;
  try {
    console.log('id', id);
    let result = undefined;
    if(id == undefined)
      result = await pool.query('INSERT INTO users (name, email, age) VALUES ($1, $2, $3) RETURNING id', [name, email, age]);
    else
      result = await pool.query('INSERT INTO users (id, name, email, age) VALUES ($1, $2, $3, $4) RETURNING id', [id, name, email, age]);
    const userId = (result as any).rows[0].id;
    res.status(201).json({ id: userId, message: 'User created successfully' });
  } catch (error) {
    logger.error('Error executing query', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/users/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  const { name, email, age } = req.body;

  const parsedAge = parseInt(age);
  if (isNaN(parsedAge)) {
    return res.status(400).json({ error: 'Age must be a valid number' });
  }

  try {
    await pool.query('UPDATE users SET name = $1, email = $2, age = $3 WHERE id = $4', [name, email, parsedAge, id]);
    res.send('User updated successfully');
  } catch (error) {
    logger.error('Error executing query', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/users/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  try {
    await pool.query('DELETE FROM users WHERE id = $1', [id]);
    res.send('User deleted successfully');
  } catch (error) {
    logger.error('Error executing query', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

const PORT = process.env.PORT || 3000;
const server: Server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

app.get('/generate-fake-data', async (req, res) => {
  const numRows = 30;
  const fakeData = generateFakeData(numRows);

  try {
      await pool.query(format("INSERT INTO users (name, email, age) VALUES %L", fakeData), []);
      res.send('Fake data generated and inserted successfully!');
  } catch (err) {
      console.error('Error inserting fake data into users table: ' + err.message);
      res.status(500).send('Internal Server Error');
  }
});

function generateFakeData(numRows: number): any[] {
  const fakeData: any[] = [];
  for (let i = 0; i < numRows; i++) {
      fakeData.push([
          faker.person.firstName() + ' ' + faker.person.lastName(),
          faker.internet.email(),
          faker.number.int({min: 18, max: 100}),
      ]);
  }
  return fakeData;
}

collectDefaultMetrics();

export default app;