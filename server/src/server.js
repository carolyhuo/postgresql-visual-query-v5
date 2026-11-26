import express from "express";
import bodyParser from "body-parser";
import cors from "cors";
import helmet from "helmet";
import mountRoutes from "./routes/index.js";
import dotenv from "dotenv";

const app = express();

const port = process.env.SERVER_PORT || 8081;

if (!dotenv.config()) {
  throw new Error("⚠️  Couldn't find .env file  ⚠️");
}

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:3000' }));
app.use(bodyParser.json());
app.use(helmet());

mountRoutes(app);

app.listen(port, () => console.log(`App listening on port ${port}!`));
