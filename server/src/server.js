import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
// eslint-disable-next-line import/extensions
import mountRoutes from './routes/index.js';

const app = express();

dotenv.config();

const port = process.env.SERVER_PORT || 8081;
const clientOrigin = process.env.CLIENT_URL || 'http://localhost:3000';
app.use(cors({ origin: clientOrigin, credentials: true }));
app.use((req, res, next) => {
  if (req.method === 'POST' && req.get('Origin') && req.get('Origin') !== clientOrigin) {
    return res.status(403).json({ message: 'Origin is not allowed.' });
  }
  return next();
});
app.use(express.json());
app.use(helmet());

mountRoutes(app);

app.listen(port, () => console.log(`App listening on port ${port}!`));
