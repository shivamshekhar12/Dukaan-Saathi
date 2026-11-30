import { Router } from 'express';
import { exportStoreTransactionsCsv } from '../export/csvExport.js';

export function createExportRoutes({ db }) {
  const router = Router();

  router.get('/transactions', (req, res, next) => {
    try {
      const csv = exportStoreTransactionsCsv(db, req.storeId);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="dukaan-saathi-transactions.csv"'
      );
      res.setHeader('Cache-Control', 'no-store');
      return res.send(csv);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
