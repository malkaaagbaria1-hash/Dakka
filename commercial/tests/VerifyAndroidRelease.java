import com.android.apksig.ApkVerifier;
import java.io.*;
import java.util.jar.*;
import java.util.zip.*;
import java.util.Arrays;
import java.util.HashSet;

// JDK 21, with the Android Gradle plugin's apksig JAR on the classpath.
// Inputs are an existing signed release APK and its corresponding signed AAB.
class VerifyAndroidRelease {
    static void require(boolean valid, String message) {
        if (!valid) throw new IllegalStateException(message);
    }
    static byte[] asset(ZipFile archive, String name) throws IOException {
        var entry = archive.getEntry(name);
        require(entry != null && entry.getSize() > 0 && entry.getSize() <= 1048576, "Unexpected asset");
        try (var stream = archive.getInputStream(entry)) { return stream.readAllBytes(); }
    }
    public static void main(String[] args) throws Exception {
        require(args.length == 2, "Pass the APK and AAB in that order");
        var result = new ApkVerifier.Builder(new File(args[0])).build().verify();
        require(result.isVerified() && result.isVerifiedUsingV1Scheme() &&
                (result.isVerifiedUsingV2Scheme() || result.isVerifiedUsingV3Scheme()), "APK signature or API 23 coverage");
        var certs = result.getSignerCertificates();
        require(certs.size() == 1, "Unexpected APK signer count");
        var signer = certs.get(0);
        signer.checkValidity();
        require(!signer.getSubjectX500Principal().getName().contains("CN=Android Debug"), "Debug certificate");
        try (var bundle = new JarFile(args[1],true); var apk = new ZipFile(args[0])) {
            var names = new HashSet<String>();
            var entries = bundle.entries();
            int verified = 0;
            while (entries.hasMoreElements()) {
                var e = entries.nextElement();
                require(names.add(e.getName()), "Duplicate bundle entry");
                if (e.isDirectory() || e.getName().matches("(?i)META-INF/(MANIFEST[.]MF|[^/]+[.](SF|RSA|DSA|EC))")) continue;
                try (var stream = bundle.getInputStream(e)) { stream.transferTo(OutputStream.nullOutputStream()); }
                var signatures = e.getCodeSigners();
                require(signatures != null && signatures.length == 1 &&
                        signer.equals(signatures[0].getSignerCertPath().getCertificates().get(0)), "Unsigned or mismatched AAB entry");
                verified++;
            }
            require(names.contains("base/manifest/AndroidManifest.xml") && names.contains("base/dex/classes.dex"), "Missing base module");
            for (String name : new String[]{"assets/capacitor.config.json","assets/capacitor.plugins.json","assets/public/index.html"}) {
                require(Arrays.equals(asset(apk,name),asset(bundle,"base/"+name)), "Mobile shell mismatch");
            }
            System.out.println("PASS APK signature, " + verified + " signed AAB entries, identical signer and shell assets");
        }
    }
}
