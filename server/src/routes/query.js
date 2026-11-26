import Router from 'express-promise-router';
// The server uses native ESM, which requires the .js extension for relative imports.
// eslint-disable-next-line import/extensions
import connectToDatabase from '../utils.js';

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

const stripLeadingComments = sql => sql.replace(/^(?:\s+|--[^\r\n]*(?:\r?\n|$)|\/\*[\s\S]*?\*\/)*/, '');

const hasMultipleStatements = (sql) => {
  let quote = null;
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
      quote = character;
    } else if (character === '$') {
      const delimiterMatch = sql.slice(index).match(/^\$[A-Za-z_0-9]*\$/);
      const delimiter = delimiterMatch && delimiterMatch[0];
      if (delimiter) {
        quote = delimiter;
        index += delimiter.length - 1;
      }
    } else if (character === ';') {
      return true;
    }
  }

  return false;
};

router.post('/query', async (req, res) => {
  let db;
  let queryResult;
  let error;
  try {
    const maxRows = getMaxRows(req.body.maxRows);
    if (typeof req.body.sql !== 'string' || !req.body.sql.trim()) {
      return res.status(400).json({ message: 'sql must be a non-empty string' });
    }

    const sql = req.body.sql.trim().replace(/;\s*$/, '');
    if (hasMultipleStatements(sql)) {
      return res.status(400).json({ message: 'Only one SQL statement is allowed' });
    }

    const queryKeyword = stripLeadingComments(sql);
    const isSelect = /^(SELECT|WITH)\b/i.test(queryKeyword);
    const hasReturningRows = /^(INSERT|UPDATE|DELETE|MERGE)\b/i.test(queryKeyword) && /\bRETURNING\b/i.test(sql);
    let boundedSql = sql;
    if (isSelect) {
      boundedSql = `SELECT * FROM (${sql}) AS bounded_query LIMIT ${maxRows}`;
    } else if (hasReturningRows) {
      boundedSql = `WITH bounded_query AS (${sql}) SELECT * FROM bounded_query LIMIT ${maxRows}`;
    }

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
