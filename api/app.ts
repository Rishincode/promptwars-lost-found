import { createApp } from '../server/app.js';
import { configureReports } from '../services/cloud.js';

export default createApp(configureReports(process.env));
