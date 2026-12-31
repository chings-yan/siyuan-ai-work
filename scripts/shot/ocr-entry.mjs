import {parentPort,workerData} from 'node:worker_threads';
import {createLocalOcr} from './ocr-node.mjs';

createLocalOcr()({mime:'image/png',bytes:workerData}).then(
  result=>parentPort.postMessage({text:result.text}),
  error=>parentPort.postMessage({code:error.code||'OCR_FAILED'})
);
