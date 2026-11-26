import Router from 'express-promise-router';
// The server uses native ESM, which requires the .js extension for relative imports.
// eslint-disable-next-line import/extensions
import connectToDatabase from '../utils.js';
// eslint-disable-next-line import/extensions
import { requireSession } from '../session.js';

const router = new Router();
const MAX_ROWS = 1000;

const getMaxRows = (requestedMaxRows) => {
  if (requestedMaxRows === undefined || requestedMaxRows === null) {
    return MAX_ROWS;
  }

  const parsedMaxRows = Number(requestedMaxRows);
  if (!Number.isSafeInteger(parsedMaxRows) || parsedMaxRows < 1) {
    const error = new Error('maxRows must be a positive integer');
    error.status = 400;
    throw error;
  }

  return Math.min(parsedMaxRows, MAX_ROWS);
};

const scanStatement = (sql) => {
  let quote = null;
  let backslashEscapes = false;
  let depth = 0;
  const tokens = [];
  let blockCommentDepth = 0;
  let lineComment = false;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const nextCharacter = sql[index + 1];

    if (lineComment) {
      if (character === '\n') {
        lineComment = false;
      }
    } else if (blockCommentDepth > 0) {
      if (character === '/' && nextCharacter === '*') {
        blockCommentDepth += 1;
        index += 1;
      } else if (character === '*' && nextCharacter === '/') {
        blockCommentDepth -= 1;
        index += 1;
      }
    } else if (quote) {
      if (quote.startsWith('$')) {
        if (sql.startsWith(quote, index)) {
          index += quote.length - 1;
          quote = null;
        }
      } else if (backslashEscapes && character === '\\') {
        index += 1;
      } else if (character === quote) {
        if (nextCharacter === quote) {
          index += 1;
        } else {
          quote = null;
        }
      }
    } else if (character === '-' && nextCharacter === '-') {
      lineComment = true;
      index += 1;
    } else if (character === '/' && nextCharacter === '*') {
      blockCommentDepth = 1;
      index += 1;
    } else if (character === "'" || character === '"') {
      if (depth === 0) tokens.push({ word: '', index });
      quote = character;
      backslashEscapes = character === "'" && /[eE]/.test(sql[index - 1] || '') &&
        !/[\w$]/.test(sql[index - 2] || '');
    } else if (character === '$') {
      const delimiterMatch = sql.slice(index).match(/^\$[A-Za-z_0-9]*\$/);
      const delimiter = delimiterMatch && delimiterMatch[0];
      if (delimiter) {
        quote = delimiter;
        index += delimiter.length - 1;
      }
    } else if (character === ';') {
      return { multiple: true, tokens };
    } else if (character === '(') {
      if (depth === 0) tokens.push({ word: '(', index });
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
      if (depth === 0) tokens.push({ word: ')', index });
    } else if (depth === 0 && character === ',') {
      tokens.push({ word: ',', index });
    } else if (depth === 0 && /[a-z_]/i.test(character)) {
      const word = /^[a-z_][\w$]*/i.exec(sql.slice(index))[0];
      tokens.push({ word: word.toUpperCase(), index });
      index += word.length - 1;
    }
  }

  return { multiple: false, tokens };
};

export const boundQuery = (sql, maxRows) => {
  const { multiple, tokens } = scanStatement(sql);
  if (multiple) {
    const error = new Error('Only one SQL statement is allowed');
    error.status = 400;
    throw error;
  }
  const mutations = ['INSERT', 'UPDATE', 'DELETE', 'MERGE'];
  const hasWith = tokens.length > 0 && tokens[0].word === 'WITH';
  const command = hasWith ? tokens.find((token, index) => {
    if (!['SELECT', ...mutations].includes(token.word) || index < 3) return false;
    const previousWord = tokens[index - 1].word;
    const nextWord = tokens[index + 1] && tokens[index + 1].word;
    return previousWord === ')' || (previousWord !== ',' && nextWord !== 'AS' && nextWord !== '(');
  }) : tokens[0];

  if ((command && command.word === 'SELECT') || (hasWith && !command)) {
    return `SELECT * FROM (${sql}\n) AS bounded_query LIMIT ${maxRows}`;
  }
  const hasReturning = command && tokens.some(token => token.index > command.index && token.word === 'RETURNING');
  if (!command || !mutations.includes(command.word) || !hasReturning) return sql;

  let alias = 'bounded_query';
  while (sql.toLowerCase().includes(alias)) alias = `_${alias}`;
  const prefix = hasWith ? `${sql.slice(0, command.index).trimEnd()}\n, ` : 'WITH ';
  const mutation = sql.slice(command.index);
  return `${prefix + alias} AS (${mutation}\n) SELECT * FROM ${alias} LIMIT ${maxRows}`;
};

router.post('/query', requireSession, async (req, res) => {
  let db;
  let queryResult;
  let error;
  try {
    const maxRows = getMaxRows(req.body.maxRows);
    if (typeof req.body.sql !== 'string' || !req.body.sql.trim()) {
      return res.status(400).json({ message: 'sql must be a non-empty string' });
    }

    const sql = req.body.sql.trim().replace(/;\s*$/, '');
    const boundedSql = boundQuery(sql, maxRows);

    db = await connectToDatabase(req);

    const query = { text: boundedSql };
    queryResult = await db.query(query);
  } catch (err) {
    error = err;
  } finally {
    if (db) {
      try {
        await db.end();
      } catch (cleanupError) {
        if (error) {
          console.error('Error closing database client:', cleanupError);
        } else {
          error = cleanupError;
        }
      }
    }
  }

  if (error) {
    const errorMsg = {
      message: error.message,
      code: error.code,
      position: error.position
    };
    const status = {
      ENOTFOUND: 502,
      ETIMEDOUT: 504,
      28000: 401,
      '28P01': 401
    }[error.code] || error.status || 400;
    return res.status(status).json(errorMsg);
  }
  return res.json(queryResult);
});

export default router;
