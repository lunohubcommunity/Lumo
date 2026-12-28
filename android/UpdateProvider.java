package app.lumo.client;
import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

// Only the single verified app update can be opened, read-only, by the installer.
public final class UpdateProvider extends ContentProvider {
 static final Uri URI=Uri.parse("content://app.lumo.client.updates/Lumo-Android.apk");
 static final String MIME="application/vnd.android.package-archive";
 static File apk(Context c){return new File(c.getCacheDir(),"Lumo-Android.apk");}
 public boolean onCreate(){return true;}
 public String getType(Uri u){return URI.equals(u)?MIME:null;}
 public ParcelFileDescriptor openFile(Uri u,String mode)throws FileNotFoundException{
  if(!URI.equals(u)||!"r".equals(mode))throw new FileNotFoundException();
  return ParcelFileDescriptor.open(apk(getContext()),ParcelFileDescriptor.MODE_READ_ONLY);
 }
 public Cursor query(Uri u,String[] columns,String s,String[] args,String order){
  if(!URI.equals(u))return null;
  File file=apk(getContext());
  if(columns==null)columns=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
  MatrixCursor cursor=new MatrixCursor(columns);
  MatrixCursor.RowBuilder row=cursor.newRow();
  for(String col:columns){
   if(OpenableColumns.DISPLAY_NAME.equals(col))row.add(file.getName());
   else if(OpenableColumns.SIZE.equals(col))row.add(file.length());
   else row.add(null);
  }
  return cursor;
 }
 public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
 public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
 public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
}
