import { useState } from 'react';

interface DeleteConfirmModalProps {
  sessionName: string;
  sessionId: string;
  onConfirm: () => void;
  onCancel: () => void;
  isDeleting: boolean;
}

export function DeleteConfirmModal({
  sessionName,
  sessionId,
  onConfirm,
  onCancel,
  isDeleting
}: DeleteConfirmModalProps) {
  const [inputValue, setInputValue] = useState('');

  const isMatch = inputValue === sessionName;

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <h2>Delete Session</h2>
        
        <div className="warning-box">
          <strong>⚠️ This action cannot be undone!</strong>
          <p>
            This will permanently delete session <code>{sessionId}</code> and all its data:
          </p>
          <ul>
            <li>All audio recordings ({sessionName})</li>
            <li>Session metadata</li>
            <li>Recording history</li>
          </ul>
        </div>

        <p className="confirm-instruction">
          To confirm deletion, type the session name below:
        </p>

        <div className="session-name-display">
          <code>{sessionName}</code>
        </div>

        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Type session name to confirm"
          className="confirm-input"
          autoFocus
        />

        <div className="modal-actions">
          <button 
            className="btn-cancel" 
            onClick={onCancel}
            disabled={isDeleting}
          >
            Cancel
          </button>
          <button
            className="btn-delete"
            onClick={onConfirm}
            disabled={!isMatch || isDeleting}
          >
            {isDeleting ? 'Deleting...' : 'Delete Session'}
          </button>
        </div>

        <style>{`
          .modal-overlay {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 1000;
          }

          .modal-content {
            background: white;
            padding: 24px;
            border-radius: 12px;
            max-width: 500px;
            width: 90%;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
          }

          .modal-content h2 {
            margin-top: 0;
            color: #d32f2f;
          }

          .warning-box {
            background: #ffebee;
            border: 1px solid #ef5350;
            border-radius: 8px;
            padding: 16px;
            margin: 16px 0;
          }

          .warning-box strong {
            color: #c62828;
            display: block;
            margin-bottom: 8px;
          }

          .warning-box p {
            margin: 8px 0;
            color: #333;
          }

          .warning-box ul {
            margin: 8px 0;
            padding-left: 20px;
            color: #333;
          }

          .warning-box li {
            margin: 4px 0;
          }

          .confirm-instruction {
            margin-top: 20px;
            margin-bottom: 8px;
            font-weight: bold;
          }

          .session-name-display {
            background: #f5f5f5;
            padding: 12px;
            border-radius: 6px;
            margin: 8px 0 16px 0;
            text-align: center;
          }

          .session-name-display code {
            font-size: 1.1em;
            font-weight: bold;
            color: #333;
            word-break: break-all;
          }

          .confirm-input {
            width: 100%;
            padding: 12px;
            font-size: 1em;
            border: 2px solid #ddd;
            border-radius: 6px;
            box-sizing: border-box;
            margin-bottom: 20px;
          }

          .confirm-input:focus {
            outline: none;
            border-color: #ef5350;
          }

          .modal-actions {
            display: flex;
            gap: 12px;
            justify-content: flex-end;
          }

          .btn-cancel {
            padding: 10px 20px;
            background: #f5f5f5;
            border: 1px solid #ddd;
            border-radius: 6px;
            cursor: pointer;
            font-size: 0.9em;
          }

          .btn-cancel:hover:not(:disabled) {
            background: #e0e0e0;
          }

          .btn-delete {
            padding: 10px 20px;
            background: #d32f2f;
            color: white;
            border: none;
            border-radius: 6px;
            cursor: pointer;
            font-size: 0.9em;
            font-weight: bold;
          }

          .btn-delete:disabled {
            background: #ffcdd2;
            color: #9e9e9e;
            cursor: not-allowed;
          }

          .btn-delete:not(:disabled):hover {
            background: #b71c1c;
          }
        `}</style>
      </div>
    </div>
  );
}
