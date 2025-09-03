# Performance Testing POC

This is a proof of concept for logging, monitoring and spike testing a node api (express) featuring:

- Artillery
- Grafana
- Prometheus

## Installation

I created a Node.js application and installed the required packages with NPM:

```bash
npm install pg            # database access
npm install express       # API framework
npm install artillery     # performance testing
npm install @faker-js/faker # fake data generation
```

## Database for the API

The API uses a PostgreSQL database, provisioned via Docker Compose alongside PGAdmin. During initialization, a database and a `users` table are created using an init script.

```yaml
version: "3"

services:
  db:
    image: postgres
    build: .
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: usersDB
    volumes:
      - ./usersdb.sql:/docker-entrypoint-initdb.d/init.sql
    ports:
      - "5432:5432"
    networks:
      - db_network

  pgadmin:
    image: dpage/pgadmin4
    restart: always
    environment:
      PGADMIN_DEFAULT_EMAIL: pgadmin4@pgadmin.org
      PGADMIN_DEFAULT_PASSWORD: admin
      PGADMIN_CONFIG_MASTER_PASSWORD_REQUIRED: "False"
    ports:
      - "5050:80"
    networks:
      - db_network
    depends_on:
      - db
    links:
      - "db:postgres"
    volumes:
      - ./servers.json:/pgadmin4/servers.json

networks:
  db_network:
```

Init script:

```sql
drop table if exists users;

create table if not exists users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100),
    email VARCHAR(100),
    age INTEGER
);
```

## The API

The API provides basic CRUD operations for a `users` table and is implemented with Express.js (in TypeScript). Example: the GET handler

```typescript
app.get("/users", async (req: Request, res: Response) => {
  try {
    const { rows } = await pool.query("SELECT * FROM users");
    res.status(200).json(rows);
  } catch (error) {
    res.status(500).json({ error: "Internal server error" });
  }
});
```

## Performance Tests

Artillery was installed via NPM, and tests are defined in a YAML file.

The configuration has two parts: `config` (target, duration, arrival rate) and `scenarios` (the steps each virtual user executes). In this POC, each user performs one GET and one POST. PUT/DELETE were omitted to avoid ID management complexity.

```yaml
config:
  target: "http://localhost:3000"
  phases:
    - duration: 60
      arrivalRate: 10

scenarios:
  - flow:
      - get:
          url: "/users"
      - post:
          url: "/users"
          json:
            name: "Test Test"
            email: "test@example.com"
            age: 30
```

### Results

Artillery can output results to the console or to JSON:

```bash
artillery run --output test-run-report.json test.yaml
```

The report includes detailed metrics such as min/max/mean and percentiles of response time:

```json
//...
"summaries": {
        "http.response_time": {
          "min": 2,
          "max": 9065,
          "count": 340,
          "mean": 966.8,
          "p50": 6,
          "median": 6,
          "p75": 206.5,
          "p90": 4231.1,
          "p95": 6064.7,
          "p99": 8868.4,
          "p999": 9047.6
        },
//...
```

You can also generate an HTML report with charts:

```bash
artillery report test-run-report.json
```

Example chart:

![](imgs/ergebnisse_artillery.png)

## Conclusion

Artillery is a convenient tool for performance testing Node.js applications. It is easy to install and use. Gatling arguably offers richer features and visualizations, but Artillery integrates more smoothly with Node.js.

# Monitoring

For monitoring, I used the same Express.js API and set up observability with Prometheus and Grafana. Both services were added to Docker Compose in a dedicated network.

## Docker Compose Update

Prometheus and Grafana were added as follows:

```yaml
version: "3"

services:
  db:
    image: postgres
    build: .
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: usersDB
    volumes:
      - ./usersdb.sql:/docker-entrypoint-initdb.d/init.sql
    ports:
      - "5432:5432"
    networks:
      - db_network

  pgadmin:
    image: dpage/pgadmin4
    restart: always
    environment:
      PGADMIN_DEFAULT_EMAIL: pgadmin4@pgadmin.org
      PGADMIN_DEFAULT_PASSWORD: admin
      PGADMIN_CONFIG_MASTER_PASSWORD_REQUIRED: "False"
    ports:
      - "5050:80"
    networks:
      - db_network
    depends_on:
      - db
    links:
      - "db:postgres"
    volumes:
      - ./servers.json:/pgadmin4/servers.json

  prometheus:
    image: prom/prometheus:latest
    volumes:
      - "./prometheus.yaml:/etc/prometheus/prometheus.yaml"
    command:
      - "--config.file=/etc/prometheus/prometheus.yaml"
    ports:
      - "9090:9090"
    networks:
      - monitoring_network

  grafana:
    image: grafana/grafana:latest
    ports:
      - "4200:3000" # Port 3000 already used by the API
    networks:
      - monitoring_network

networks:
  monitoring_network:
  db_network:
```

## Prometheus

First, I created a configuration file pointing Prometheus to the API from which it should scrape metrics. This file is mounted into the container:

```yaml
global:
  scrape_interval: 5s

scrape_configs:
  - job_name: "express-api"
    static_configs:
      - targets: ["host.docker.internal:3000"]
```

Then I installed the Prometheus client and exposed a `/metrics` endpoint. Prometheus scrapes it every 5 seconds.

```bash
npm install prom-client
```

```typescript
// Endpoint for Prometheus
app.get("/metrics", (req, res) => {
  res.setHeader("Content-Type", register.contentType);
  register.metrics().then((data) => res.send(data));
});

// Start collecting default metrics
collectDefaultMetrics();
```

Verify that metrics are being produced:
![](imgs/metrics.png)

Once Prometheus is running, the metrics are queryable, for example:
![](imgs/query.png)

![](imgs/graph_prometheus.png)

## Grafana

On first login, use admin/admin, then configure the Prometheus data source and build a dashboard to visualize the metrics.

Example (scrape duration):

![](imgs/grafana.png)

# Logging

For logging, I chose Grafana Loki as a lightweight alternative to the ELK stack. Loki runs as a single container and integrates seamlessly with Grafana.

## Installation

Loki was added to Docker Compose:

```yaml
loki:
  image: grafana/loki:latest
  ports:
    - "3100:3100"
  networks:
    - monitoring_network
```

For application logs, I used Winston and the winston-loki transport to forward logs to Loki:

```bash
npm install winston
npm install winston-loki
```

In this example, a middleware logs all requests, and errors are logged explicitly:

```typescript
// Logging
const logger = winston.createLogger({
  transports: [
    new LokiTransport({
      host: "http://localhost:3100",
      json: true,
      format: winston.format.json(),
      replaceTimestamp: true,
      onConnectionError: (err) => console.error(err),
    }),
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.simple(),
        winston.format.colorize()
      ),
    }),
  ],
});

// Middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  logger.info(`${req.method} ${req.url}`);
  next();
});

// Error logging
app.get("/users", async (req: Request, res: Response) => {
  try {
    const { rows } = await pool.query("SELECT * FROM users");
    res.status(200).json(rows);
  } catch (error) {
    logger.error("Error executing query", { error: error.message });
    res.status(500).json({ error: "Internal server error" });
  }
});
```

### Results

With Grafana, it is possible to visualize Loki logs by adding it as a data source. For example, display logs in a table:

![](imgs/logging_tabelle.png)

Or build graphs—for example, requests per minute. Running the Artillery test again makes the pattern clearly visible:

![](imgs/logging_graph.png)
