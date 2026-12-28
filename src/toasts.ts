import { toast } from 'react-toastify';
import { cleanErrorMessage, isGameNotice } from './errorMessage';

export async function toastOnError<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error: any) {
    const msg = cleanErrorMessage(error);
    if (isGameNotice(error)) {
      // Игровые предусловия (КД рыбалки, «нужен инструмент», «слишком далеко»,
      // «не расположен к разговору») — уведомление, а не красный крестик ошибки.
      toast.info(msg, { autoClose: 5000 });
    } else {
      toast.error(msg);
    }
    throw error;
  }
}
