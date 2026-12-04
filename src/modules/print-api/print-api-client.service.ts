import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';

export interface PrintApiCreateOrder {
  id?: string;
  email?: string;
  items: Array<{
    productId: string;
    pageCount: number;
    quantity: number;
    options: Array<{ id: string; value: string }>;
    files?: { content: string; cover: string }; // omit to upload directly
  }>;
  shipping: {
    address: {
      name: string;
      line1: string;
      line2?: string;
      postCode: string;
      city: string;
      country: string; // ISO 3166-1 alpha-2
    };
  };
}

export interface PrintApiOrder {
  id: string;
  status: string; // Created | Processing | Shipped | Cancelled
  trackingUrl?: string;
  trackingNumber?: string;
  trackingCode?: string;
  items?: Array<{
    id: string;
    files?: {
      content?: { status?: string; uploadUrl?: string };
      cover?: { status?: string; uploadUrl?: string };
    };
  }>;
  [key: string]: any;
}

@Injectable()
export class PrintApiClientService {
  private readonly logger = new Logger(PrintApiClientService.name);
  private token?: { value: string; expiresAt: number };

  constructor(private readonly configService: ConfigService) {}

  private get baseUrl() {
    return (this.configService.get<string>('printApi.baseUrl') || '').replace(
      /\/+$/,
      '',
    );
  }

  /** OAuth2 client-credentials token, cached until shortly before it expires. */
  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) {
      return this.token.value;
    }

    const clientId = this.configService.get<string>('printApi.clientId');
    const clientSecret = this.configService.get<string>(
      'printApi.clientSecret',
    );
    if (!clientId || !clientSecret) {
      throw new BadGatewayException('Print API credentials are not configured');
    }

    try {
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      });
      const res = await axios.post<{
        access_token: string;
        expires_in: number;
      }>(`${this.baseUrl}/v2/oauth`, body.toString(), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 30_000,
      });
      this.token = {
        value: res.data.access_token,
        expiresAt: Date.now() + (Number(res.data.expires_in) - 300) * 1000,
      };
      return this.token.value;
    } catch (error) {
      const err = error as AxiosError<any>;
      const detail = err.response?.data
        ? JSON.stringify(err.response.data)
        : err.message;
      this.logger.error(`Print API login failed: ${detail}`);
      throw new BadGatewayException(`Print API login failed: ${detail}`);
    }
  }

  private async request<T>(
    method: 'get' | 'post',
    path: string,
    data?: unknown,
  ): Promise<T> {
    const token = await this.getToken();
    try {
      const res = await axios.request<T>({
        method,
        url: `${this.baseUrl}${path}`,
        data,
        timeout: 60_000,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(data ? { 'Content-Type': 'application/json' } : {}),
        },
      });
      return res.data;
    } catch (error) {
      const err = error as AxiosError<any>;
      if (err.response?.status === 401) this.token = undefined;
      const detail = err.response?.data
        ? JSON.stringify(err.response.data)
        : err.message;
      this.logger.error(
        `Print API ${method.toUpperCase()} ${path} failed: ${detail}`,
      );
      throw new BadGatewayException(`Print API request failed: ${detail}`);
    }
  }

  /** Uploads one PDF straight to Print API (the file is the raw request body). */
  async uploadFile(uploadUrl: string, file: Buffer) {
    const token = await this.getToken();
    try {
      await axios.post(uploadUrl, file, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/pdf',
        },
        maxBodyLength: Infinity, // axios blocks bodies over 10 MB by default
        maxContentLength: Infinity,
        timeout: 10 * 60_000,
      });
    } catch (error) {
      const err = error as AxiosError<any>;
      if (err.response?.status === 401) this.token = undefined;
      const detail = err.response?.data
        ? JSON.stringify(err.response.data)
        : err.message;
      this.logger.error(`Print API file upload failed: ${detail}`);
      throw new BadGatewayException(`Print API file upload failed: ${detail}`);
    }
  }

  createOrder(payload: PrintApiCreateOrder) {
    return this.request<PrintApiOrder>('post', '/v2/orders', payload);
  }

  getOrder(id: string) {
    return this.request<PrintApiOrder>(
      'get',
      `/v2/orders/${encodeURIComponent(id)}`,
    );
  }
}
