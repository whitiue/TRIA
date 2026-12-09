import { env } from '../config/env';
import {
  mockAlertsService,
  mockAuthService,
  mockConfigService,
  mockLinesService,
  mockMetricsService,
  mockStopsService,
  mockStreamService,
  mockSystemService,
} from './mockServices';
import {
  realAlertsService,
  realAuthService,
  realConfigService,
  realLinesService,
  realMetricsService,
  realStopsService,
  realStreamService,
  realSystemService,
} from './realServices';

export { validateLineConfigInput } from './configValidation';
export type { ConfigValidationErrors } from './configValidation';
export { getAuthHeaders, getAuthToken } from './authToken';
export type {
  AuthService,
  LinesService,
  LineCameraUpdatePayload,
  StreamService,
  AlertsService,
  ConfigService,
  MetricsService,
  StopsService,
  SystemService,
} from './types';

export const authService = env.useMocks ? mockAuthService : realAuthService;
export const linesService = env.useMocks ? mockLinesService : realLinesService;
export const streamService = env.useMocks ? mockStreamService : realStreamService;
export const alertsService = env.useMocks ? mockAlertsService : realAlertsService;
export const configService = env.useMocks ? mockConfigService : realConfigService;
export const metricsService = env.useMocks ? mockMetricsService : realMetricsService;
export const stopsService = env.useMocks ? mockStopsService : realStopsService;
export const systemService = env.useMocks ? mockSystemService : realSystemService;
