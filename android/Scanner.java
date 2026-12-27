package app.lumo.client;
import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.hardware.Camera;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

@SuppressWarnings("deprecation")
public final class Scanner extends Activity implements SurfaceHolder.Callback, Camera.PreviewCallback {
 private Camera camera;
 private SurfaceHolder surface;
 private final AtomicBoolean reading=new AtomicBoolean();
 private final ExecutorService worker=Executors.newSingleThreadExecutor();
 private volatile boolean closed;
 @Override public void onCreate(Bundle b){
  super.onCreate(b);
  FrameLayout frame=new FrameLayout(this);
  SurfaceView preview=new SurfaceView(this);
  frame.addView(preview);preview.getHolder().addCallback(this);
  Button back=new Button(this);back.setText("Отмена");
  back.setOnClickListener(v->finish());
  TextView hint=new TextView(this);hint.setText("Наведите камеру на QR-код");
  hint.setTextSize(18);hint.setBackgroundColor(0xbb14141a);hint.setTextColor(0xffffffff);
  hint.setGravity(Gravity.CENTER);hint.setPadding(24,60,24,36);
  frame.addView(hint,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
  FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
  lp.bottomMargin=90;frame.addView(back,lp);setContentView(frame);
 }
 public void surfaceCreated(SurfaceHolder h){surface=h;open();}
 public void surfaceChanged(SurfaceHolder h,int format,int w,int height){}
 public void surfaceDestroyed(SurfaceHolder h){surface=null;release();}
 @Override public void onResume(){super.onResume();closed=false;open();}
 @Override public void onPause(){closed=true;release();super.onPause();}
 @Override public void onDestroy(){worker.shutdownNow();super.onDestroy();}
 private void open(){
  if(surface==null||camera!=null||closed)return;
  try{
   camera=Camera.open();
   Camera.Parameters p=camera.getParameters();
   Camera.Size size=null;
   for(Camera.Size x:p.getSupportedPreviewSizes()){
    if(x.width<=1280&&(size==null||x.width>size.width))size=x;
   }
   if(size!=null)p.setPreviewSize(size.width,size.height);
   if(p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
    p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
   camera.setParameters(p);
   Camera.CameraInfo ci=new Camera.CameraInfo();Camera.getCameraInfo(0,ci);
   camera.setDisplayOrientation((ci.orientation-getWindowManager().getDefaultDisplay().getRotation()*90+360)%360);
   camera.setPreviewDisplay(surface);camera.setPreviewCallback(this);camera.startPreview();
  }catch(Exception e){release();Toast.makeText(this,"Камера недоступна",Toast.LENGTH_SHORT).show();finish();}
 }
 private void release(){
  if(camera!=null){try{camera.setPreviewCallback(null);camera.stopPreview();}catch(Exception ignored){}camera.release();camera=null;}
 }
 public void onPreviewFrame(byte[] frame,Camera c){
  if(closed||camera==null||frame==null||!reading.compareAndSet(false,true))return;
  Camera.Size s=c.getParameters().getPreviewSize();
  worker.execute(()->{
   try{
    LuminanceSource src=new PlanarYUVLuminanceSource(frame,s.width,s.height,0,0,s.width,s.height,false);
    Result data=new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src)));
    runOnUiThread(()->{
     if(!closed){closed=true;setResult(RESULT_OK,new Intent().putExtra("value",data.getText()));finish();}
    });
   }catch(Exception e){reading.set(false);}
  });
 }
}
