import { registerAs } from '@nestjs/config';

export default registerAs('printApi', () => ({
  baseUrl: process.env.PRINTAPI_BASE_URL || 'https://test.printapi.nl',
  clientId: process.env.PRINTAPI_CLIENT_ID,
  clientSecret: process.env.PRINTAPI_CLIENT_SECRET,
}));
