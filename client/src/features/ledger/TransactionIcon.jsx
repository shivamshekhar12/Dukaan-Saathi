import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CircleDollarSign,
  HandCoins,
  ReceiptText,
  RotateCcw,
  ShoppingBag,
} from 'lucide-react';

export function TransactionTypeIcon({ iconKey, size = 16 }) {
  switch (iconKey) {
    case 'repayment':
    case 'transfer_in':
      return <ArrowDownLeft size={size} aria-hidden="true" />;
    case 'expense':
    case 'transfer_out':
      return <ArrowUpRight size={size} aria-hidden="true" />;
    case 'sale':
      return <CircleDollarSign size={size} aria-hidden="true" />;
    case 'credit':
      return <HandCoins size={size} aria-hidden="true" />;
    case 'purchase':
      return <ShoppingBag size={size} aria-hidden="true" />;
    case 'reversal':
      return <RotateCcw size={size} aria-hidden="true" />;
    default:
      return <ReceiptText size={size} aria-hidden="true" />;
  }
}
