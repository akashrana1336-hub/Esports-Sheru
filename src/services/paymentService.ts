import { auth, db } from '../lib/firebase';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { PaymentGateway } from '../types';

export interface ZapUpiInitiateResult {
  success: boolean;
  type: 'zapupi';
  amount: number;
  order_id: string;
  payment_url: string;
  redirect_url?: string;
  pay_id?: string;
  txPersisted?: boolean;
  config?: PaymentGateway | null;
}

class PaymentService {
  private activeGateway: PaymentGateway | null = null;

  public getActiveGateway(): PaymentGateway | null {
    return this.activeGateway;
  }

  public async getActiveGatewayAsync(): Promise<PaymentGateway | null> {
    try {
      const zapSnap = await getDoc(doc(db, 'paymentSettings', 'zapupi'));
      if (zapSnap.exists()) {
        const data = zapSnap.data() as PaymentGateway;
        if (data.isActive) {
          const gw = { ...data, id: 'zapupi' };
          this.activeGateway = gw;
          return gw;
        }
      }
    } catch {
      // Fallback to active query if direct doc read was unavailable or inactive
    }

    try {
      const q = query(collection(db, 'paymentSettings'), where('isActive', '==', true));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const docs = snap.docs.map((d) => ({ ...(d.data() as PaymentGateway), id: d.id }));
        const zapDoc = docs.find(
          (g) => g.id.toLowerCase() === 'zapupi' || g.name?.toLowerCase().includes('zapupi')
        );
        if (zapDoc) {
          this.activeGateway = zapDoc;
          return zapDoc;
        }
      }
      this.activeGateway = null;
    } catch (error: any) {
      console.warn('[PaymentService] ZapUPI gateway fetch notice:', error?.message || error);
    }

    return this.activeGateway;
  }

  private async getAuthHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const token = await auth.currentUser?.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Proceed without token if unavailable
    }
    return headers;
  }

  public async initiateDeposit(amount: number, userId: string): Promise<ZapUpiInitiateResult> {
    const gateway = await this.getActiveGatewayAsync();
    if (!gateway) {
      throw new Error('ZapUPI gateway is disabled. Enable ZapUPI inside Admin Panel -> Payment.');
    }

    const headers = await this.getAuthHeaders();
    const res = await fetch('/api/zapupi/create-order', {
      method: 'POST',
      headers,
      body: JSON.stringify({ amount, userId }),
    });

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');

    if (!res.ok) {
      if (isJson) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || errBody.message || `ZapUPI error (${res.status})`);
      }
      const text = await res.text().catch(() => '');
      throw new Error(`Server error (${res.status}): ${text.slice(0, 120)}`);
    }

    const data = isJson ? await res.json() : {};
    if (!data?.payment_url && !data?.redirect_url) {
      throw new Error(data?.error || 'ZapUPI did not return a valid payment link.');
    }

    return {
      success: true,
      type: 'zapupi',
      amount,
      order_id: data.order_id,
      payment_url: data.payment_url || data.redirect_url,
      redirect_url: data.redirect_url || data.payment_url,
      pay_id: data.pay_id,
      txPersisted: data.txPersisted,
      config: gateway,
    };
  }

  public async checkZapUpiStatus(orderId: string, action: 'check' | 'cancel' = 'check') {
    const headers = await this.getAuthHeaders();
    const res = await fetch('/api/zapupi/check-status', {
      method: 'POST',
      headers,
      body: JSON.stringify({ order_id: orderId, action }),
    });
    if (!res.ok) {
      return null;
    }
    return res.json();
  }

  public async cancelZapUpiOrder(orderId: string) {
    return this.checkZapUpiStatus(orderId, 'cancel');
  }

  public dispose() {
    this.activeGateway = null;
  }
}

export const paymentService = new PaymentService();
