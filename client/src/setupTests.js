/* eslint @typescript-eslint/no-var-requires: off */
const { TextDecoder, TextEncoder } = require('node:util');
const { ReadableStream, TransformStream, WritableStream } = require('stream/web');

Object.assign(globalThis, {
  TextEncoder,
  TextDecoder,
  ReadableStream,
  TransformStream,
  WritableStream,
});

const Enzyme = require('enzyme');
const Adapter = require('@wojtekmaj/enzyme-adapter-react-17');

Enzyme.configure({ adapter: new Adapter() });

jest.mock('reactstrap', () => {
  const reactstrap = jest.requireActual('reactstrap');

  return {
    ...reactstrap,
    Popover: () => null,
    Tooltip: () => null,
    UncontrolledTooltip: () => null,
  };
});
