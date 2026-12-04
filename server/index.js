import express from  "express";
import bodyParser from "body-parser";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import helmet from "helmet";   
import morgan from "morgan";
import  Path  from "path";
import { fileURLToPath } from "url";
import crypto from "crypto";
import path from "path";
import { register } from "./controllers/auth.js";
import { createPost } from "./controllers/posts.js";                        
import authRoutes from "./routes/auth.js"
import userRoutes from "./routes/users.js"
import postRoutes from './routes/posts.js'
import { verifyToken } from "./middleware/auth.js";
import User from "./models/User.js"; 
import Post from "./models/Post.js";
import { users, posts } from "./data/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);
dotenv.config();
const app = express();
app.use(express.json());
app.use(helmet());
app.use(helmet.crossOriginResourcePolicy({policy:"cross-origin"}));
app.use (morgan("common"));
app.use(bodyParser.json({limit : "30mb" , extended : true }));    
app.use(bodyParser.urlencoded({limit : "30mb" , extended : true}));
app.use(cors(process.env.CLIENT_URL ? { origin: process.env.CLIENT_URL } : undefined));
app.use("/assets" , express.static(path.join(__dirname,"public/assets")));
 


const storage = multer.diskStorage({
    destination: function (req,file,cb){
        cb(null,"public/assets")
    },
    filename : function (req,file,cb) {
        // random name: never trust or reuse the client's file name
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, `${crypto.randomUUID()}${ext}`)
    }
});

const ALLOWED_IMAGES = [".jpg", ".jpeg", ".png", ".gif", ".webp"];
const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const ok = file.mimetype.startsWith("image/") &&
            ALLOWED_IMAGES.includes(path.extname(file.originalname).toLowerCase());
        cb(ok ? null : new Error("Only image files are allowed"), ok);
    },
})


app.post("/auth/register" , upload.single('picture'), register)
app.post('/posts' , verifyToken ,upload.single('picture'),createPost )

app.use('/auth' , authRoutes)
app.use('/users',userRoutes)
app.use('/posts', postRoutes)
const PORT =process.env.PORT || 6001;
mongoose.connect(process.env.MONGO_URL).then(() => {
    app.listen(PORT , () => console.log(`server port : ${PORT}`))

    //add data 

    // User.insertMany(users);
    // Post.insertMany(posts);
}).catch((error) => console.log(`${error} don't connection`))
