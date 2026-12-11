import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CheckCircle2,
  Trash2,
  Edit3,
  PlusCircle,
  RotateCcw,
  X,
  Info,
  AlertCircle,
} from 'lucide-react';

export type ToastType = 'create' | 'update' | 'delete' | 'reset' | 'info' | 'support' | 'error';

export interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  message: string;
  reportId?: string;
}

interface CrudToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
}

export const CrudToast: React.FC<CrudToastProps> = ({ toast, onClose }) => {
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => {
        onClose();
      }, 4500);
      return () => clearTimeout(timer);
    }
  }, [toast, onClose]);

  const iconConfigMap: Record<
    ToastType,
    { bg: string; border: string; icon: React.ReactNode }
  > = {
    create: {
      bg: 'bg-emerald-600',
      border: 'border-slate-200 dark:border-slate-800',
      icon: <PlusCircle size={18} className="text-white" />,
    },
    support: {
      bg: 'bg-emerald-600',
      border: 'border-emerald-200 dark:border-emerald-800/80',
      icon: <CheckCircle2 size={18} className="text-white" />,
    },
    update: {
      bg: 'bg-blue-600',
      border: 'border-slate-200 dark:border-slate-800',
      icon: <Edit3 size={18} className="text-white" />,
    },
    delete: {
      bg: 'bg-rose-600',
      border: 'border-slate-200 dark:border-slate-800',
      icon: <Trash2 size={18} className="text-white" />,
    },
    error: {
      bg: 'bg-rose-600',
      border: 'border-rose-200 dark:border-rose-800/80',
      icon: <AlertCircle size={18} className="text-white" />,
    },
    reset: {
      bg: 'bg-amber-600',
      border: 'border-slate-200 dark:border-slate-800',
      icon: <RotateCcw size={18} className="text-white" />,
    },
    info: {
      bg: 'bg-sky-600',
      border: 'border-sky-200 dark:border-sky-800/80',
      icon: <Info size={18} className="text-white" />,
    },
  };

  return (
    <div
      className="fixed top-20 right-4 left-4 sm:left-auto sm:right-6 z-50 pointer-events-none flex justify-center sm:justify-end"
      role="status"
      aria-live="polite"
    >
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-slate-900 border ${iconConfigMap[toast.type].border} shadow-2xl max-w-md w-full`}
          >
            <div
              className={`p-2.5 rounded-xl ${iconConfigMap[toast.type].bg} text-white shrink-0 shadow-sm mt-0.5`}
            >
              {iconConfigMap[toast.type].icon}
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                {toast.title}
              </h4>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                {toast.message}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup notifikasi"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            >
              <X size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
