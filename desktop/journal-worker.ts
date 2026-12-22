import { parentPort, workerData } from 'node:worker_threads'
import { scanAgentFiles } from './agentFiles.ts'
parentPort?.postMessage(scanAgentFiles(workerData.home, workerData.query))
